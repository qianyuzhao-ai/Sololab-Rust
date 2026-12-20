//! Capture only the requested tab and apply backpressure before taking another
//! screenshot. No external binary, desktop capture permission or frame IPC.
use super::*;
use crate::browser::{default_recording_path, BrowserRecordingState};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::sync::atomic::{AtomicUsize, Ordering};
use tokio::sync::mpsc;

type Frame = (Vec<u8>, i64);
type Outcome = Result<(), String>;
static WRITERS: AtomicUsize = AtomicUsize::new(0);

struct Source {
    frames: mpsc::Receiver<Frame>,
    current: Vec<u8>,
}

extern "C" {
    fn chromium_write_video(
        path: *const c_char,
        source: *mut c_void,
        next: extern "C" fn(*mut c_void, *mut usize, *mut i64) -> *const u8,
    ) -> bool;
}

extern "C" fn next_frame(source: *mut c_void, len: *mut usize, time: *mut i64) -> *const u8 {
    // SAFETY: the synchronous encoder passes back its caller's Source and two
    // writable slots. Keep the slice alive until its next call or return.
    let source = unsafe { &mut *source.cast::<Source>() };
    let Some((bytes, ms)) = source.frames.blocking_recv() else {
        return std::ptr::null();
    };
    source.current = bytes;
    unsafe {
        *time = ms;
        *len = source.current.len();
    }
    source.current.as_ptr()
}

pub(super) struct Recording {
    path: String,
    stop: oneshot::Sender<()>,
    done: oneshot::Receiver<Outcome>,
}

impl Recording {
    pub(super) async fn finish(self) -> Result<BrowserRecordingState, String> {
        let _ = self.stop.send(());
        self.done.await.map_err(|_| "录屏已中断")??;
        Ok(BrowserRecordingState {
            active: false,
            path: Some(self.path),
        })
    }
}

pub(super) async fn flush() {
    let _ = tokio::time::timeout(Duration::from_secs(18), async {
        while WRITERS.load(Ordering::Acquire) != 0 {
            tokio::time::sleep(Duration::from_millis(40)).await;
        }
    })
    .await;
}

impl Engine {
    async fn video_frame(&'static self, tab: &str) -> Result<Vec<u8>, String> {
        self.authorize("download", None)?;
        STANDARD
            .decode(self.screenshot(tab, false).await?.data)
            .map_err(|_| "未能读取录屏画面".into())
    }

    pub(super) async fn record(&'static self, id: i32) -> Result<BrowserRecordingState, String> {
        if self.with_tab(id, |t| t.recording.is_some())? {
            return Err("此标签页已在录屏".into());
        }
        let tab = format!("t{id}");
        let first = self.video_frame(&tab).await?;
        let output = default_recording_path();
        let path = output.to_string_lossy().into_owned();
        let filename =
            CString::new(output.as_os_str().as_encoded_bytes()).map_err(|e| e.to_string())?;
        let (stop, mut cancelled) = oneshot::channel();
        let (done, result) = oneshot::channel();
        let (sender, frames) = mpsc::channel(1);
        sender.try_send((first, 0)).map_err(|_| "无法开始录屏")?;
        let page = self.with_tab(id, |t| {
            t.recording = Some(Recording {
                path: path.clone(),
                stop,
                done: result,
            });
            t.page.recording = true;
            t.page.revision += 1;
            t.page.clone()
        })?;
        self.emit("updated", &page);
        WRITERS.fetch_add(1, Ordering::Release);
        let writer = tokio::task::spawn_blocking(move || {
            let mut source = Source {
                frames,
                current: Vec::new(),
            };
            // SAFETY: the native call is synchronous and never retains either pointer.
            unsafe {
                chromium_write_video(
                    filename.as_ptr(),
                    (&mut source as *mut Source).cast(),
                    next_frame,
                )
            }
        });
        let active = BrowserRecordingState {
            active: true,
            path: Some(path.clone()),
        };
        tokio::spawn(async move {
            let start = std::time::Instant::now();
            let capture = async {
                loop {
                    tokio::time::sleep(Duration::from_millis(125)).await;
                    let Ok(slot) = sender.reserve().await else {
                        break;
                    };
                    let Ok(frame) = self.video_frame(&tab).await else {
                        break;
                    };
                    slot.send((frame, start.elapsed().as_millis() as i64));
                }
            };
            tokio::select! { _ = &mut cancelled => {}, _ = capture => {} }
            drop(sender);
            let saved = writer.await.unwrap_or(false);
            WRITERS.fetch_sub(1, Ordering::Release);
            if let Ok(page) = self.with_tab(id, |t| {
                if t.recording.as_ref().is_some_and(|r| r.path == path) {
                    t.recording.take();
                }
                t.page.recording = t.recording.is_some();
                t.page.revision += 1;
                t.page.clone()
            }) {
                self.emit("updated", &page);
            }
            let _ = done.send(if saved {
                Ok(())
            } else {
                Err("录屏保存失败，请检查下载目录和磁盘空间".into())
            });
        });
        Ok(active)
    }
}
