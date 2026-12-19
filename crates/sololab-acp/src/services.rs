//! Discover native CLI development services that bypass ACP terminal/create.
//! A port or workspace path alone is never evidence of process ownership.
use crate::terminal::RunningProcess;
use nix::{
    sys::signal::{kill, Signal},
    unistd::Pid,
};
use std::{collections::HashMap, process::Command};

struct Process {
    parent: u32,
    group: u32,
    started: String,
    age: u64,
}

fn snapshot() -> Result<HashMap<u32, Process>, String> {
    // The system-wide snapshot deliberately excludes arguments and environment.
    let output = Command::new("/bin/ps")
        .env("LC_ALL", "C")
        .args(["-axo", "pid=,ppid=,pgid=,etime=,lstart="])
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err("无法读取进程状态".into());
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse().ok()?;
            let parent = fields.next()?.parse().ok()?;
            let group = fields.next()?.parse().ok()?;
            let time = fields.next()?;
            let (days, clock) = time.split_once('-').unwrap_or(("0", time));
            let age = days.parse::<u64>().ok()? * 86400
                + clock
                    .split(':')
                    .try_fold(0u64, |n, x| Some(n * 60 + x.parse::<u64>().ok()?))?;
            let started = fields.collect::<Vec<_>>().join("-");
            Some((
                pid,
                Process {
                    parent,
                    group,
                    age,
                    started,
                },
            ))
        })
        .collect())
}

fn owned(table: &HashMap<u32, Process>, mut pid: u32, agents: &[u32]) -> bool {
    for _ in 0..64 {
        if agents.contains(&pid) {
            return true;
        }
        let Some(p) = table.get(&pid) else {
            return false;
        };
        if p.parent <= 1 {
            return false;
        }
        pid = p.parent;
    }
    false
}

fn dev_command(args: &str) -> Option<String> {
    let mut words = args.split_whitespace();
    let mut program = words.next()?.rsplit('/').next()?;
    if program == "node" {
        program = words.next()?.rsplit('/').next()?;
    }
    let package = match program {
        "pnpm" | "pnpm.cjs" | "pnpm.js" => "pnpm",
        "npm" | "npm-cli.js" => "npm",
        "yarn" | "yarn.js" => "yarn",
        "bun" => "bun",
        "vite" | "vite.js" => return Some("vite".into()),
        "cargo" if words.next() == Some("watch") => return Some("cargo watch".into()),
        _ => return None,
    };
    let mut script = words.next()?;
    if script == "run" {
        script = words.next()?;
    }
    matches!(script, "dev" | "start" | "serve" | "watch" | "preview")
        .then(|| format!("{package} {script}"))
}

fn pid_list(pids: &[u32]) -> String {
    pids.iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",")
}

fn preview(members: &[u32]) -> Option<String> {
    let result = Command::new("/usr/sbin/lsof")
        .args([
            "-nP",
            "-a",
            "-p",
            &pid_list(members),
            "-iTCP",
            "-sTCP:LISTEN",
            "-Fn",
        ])
        .output()
        .ok()?;
    String::from_utf8_lossy(&result.stdout)
        .lines()
        .find_map(|line| {
            let (host, port) = line.strip_prefix('n')?.rsplit_once(':')?;
            if !matches!(host, "*" | "127.0.0.1" | "[::1]") {
                return None;
            }
            Some(format!("http://localhost:{}/", port.parse::<u16>().ok()?))
        })
}

fn descendants(table: &HashMap<u32, Process>, root: u32) -> Vec<u32> {
    table
        .keys()
        .copied()
        .filter(|&pid| pid > 1 && owned(table, pid, &[root]))
        .collect()
}

fn service_id(pid: u32, process: &Process) -> String {
    format!("service-{pid}-{}", process.started)
}

pub fn services(agents: &[u32], urls: bool) -> Result<Vec<RunningProcess>, String> {
    let table = snapshot()?;
    let children: Vec<_> = table
        .keys()
        .copied()
        .filter(|&pid| pid > 1 && !agents.contains(&pid) && owned(&table, pid, agents))
        .collect();
    if children.is_empty() {
        return Ok(vec![]);
    }
    // Inspect arguments only for descendants. Export only the recognized command name.
    let output = Command::new("/bin/ps")
        .args(["-ww", "-p", &pid_list(&children), "-o", "pid=,command="])
        .output()
        .map_err(|e| e.to_string())?;
    let candidates: HashMap<u32, String> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let (id, args) = line.trim().split_once(char::is_whitespace)?;
            let pid = id.parse().ok()?;
            if !children.contains(&pid) {
                return None;
            }
            Some((pid, dev_command(args)?))
        })
        .collect();
    let roots: Vec<_> = candidates.keys().copied().collect();
    let mut result = Vec::new();
    for (pid, command) in candidates {
        let process = &table[&pid];
        // pnpm may spawn another group for Vite. Present the outer command only.
        if owned(&table, process.parent, &roots) {
            continue;
        }
        let members = descendants(&table, pid);
        if members.iter().any(|id| agents.contains(id)) {
            continue;
        }
        result.push(RunningProcess {
            id: service_id(pid, process),
            command,
            elapsed_seconds: process.age,
            output: None,
            url: if urls { preview(&members) } else { None },
        });
    }
    Ok(result)
}

pub(crate) fn stop_nested_groups(root: u32) {
    let Ok(table) = snapshot() else { return };
    for pid in descendants(&table, root) {
        if table[&pid].group != root {
            let _ = kill(Pid::from_raw(pid as i32), Signal::SIGKILL);
        }
    }
}

pub fn stop(agents: &[u32], id: &str) -> Result<(), String> {
    if !services(agents, false)?.iter().any(|row| row.id == id) {
        return Err("进程已退出或归属已改变".into());
    }
    // Resolve the opaque ID against a fresh snapshot before signalling any process.
    let table = snapshot()?;
    let (&root, _) = table
        .iter()
        .find(|(pid, p)| service_id(**pid, p) == id && owned(&table, p.parent, agents))
        .ok_or("进程已退出或归属已改变")?;
    let mut members = descendants(&table, root);
    if members.iter().any(|pid| agents.contains(pid)) {
        return Err("无法确认进程归属".into());
    }
    members.sort_by_key(|pid| *pid == root);
    for &pid in &members {
        match kill(Pid::from_raw(pid as i32), Signal::SIGTERM) {
            Ok(()) | Err(nix::errno::Errno::ESRCH) => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    for _ in 0..40 {
        std::thread::sleep(std::time::Duration::from_millis(75));
        let latest = snapshot()?;
        if members.iter().all(|pid| {
            latest
                .get(pid)
                .is_none_or(|p| p.started != table[pid].started)
        }) {
            return Ok(());
        }
    }
    Err("进程未退出，请检查服务状态".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stops_only_a_verified_live_service_group() {
        use std::os::unix::process::CommandExt;
        let mut child = Command::new("/bin/sleep")
            .arg0("vite")
            .arg("15")
            .process_group(0)
            .spawn()
            .unwrap();
        let id = child.id();
        let agents = [std::process::id()];
        let prefix = format!("service-{id}-");
        let rows = services(&agents, false).unwrap();
        let Some(service) = rows.iter().find(|s| s.id.starts_with(&prefix)) else {
            let _ = child.kill();
            let _ = child.wait();
            panic!("expected test service");
        };
        assert!(stop(&[], &service.id).is_err());
        assert!(stop(&agents, &format!("{}-stale", service.id)).is_err());
        assert!(child.try_wait().unwrap().is_none());
        let waiter = std::thread::spawn(move || child.wait().unwrap());
        stop(&agents, &service.id).unwrap();
        assert!(!waiter.join().unwrap().success());
    }

    #[test]
    #[ignore = "requires pnpm and node on PATH"]
    fn stops_a_real_pnpm_dev_server_and_releases_its_port() {
        use std::os::unix::process::CommandExt;
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(
            dir.join("package.json"),
            r#"{"scripts":{"dev":"node server.cjs"}}"#,
        )
        .unwrap();
        std::fs::write(dir.join("server.cjs"), "const s=require('http').createServer(); s.listen(0,'127.0.0.1',()=>require('fs').writeFileSync('port',String(s.address().port))); setTimeout(()=>process.exit(),15000);").unwrap();
        let mut child = Command::new("pnpm")
            .arg("dev")
            .current_dir(&dir)
            .process_group(0)
            .spawn()
            .unwrap();
        let id = child.id();
        let agents = [std::process::id()];
        let waiter = std::thread::spawn(move || child.wait().unwrap());
        for _ in 0..100 {
            if dir.join("port").exists() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        let port = std::fs::read_to_string(dir.join("port")).unwrap();
        let service = services(&agents, true)
            .unwrap()
            .into_iter()
            .find(|row| row.id.starts_with(&format!("service-{id}-")))
            .unwrap();
        let stopped = stop(&agents, &service.id);
        let _ = waiter.join();
        std::fs::remove_dir_all(dir).unwrap();
        stopped.unwrap();
        assert_eq!(service.url, Some(format!("http://localhost:{port}/")));
        assert!(std::net::TcpListener::bind(format!("127.0.0.1:{port}")).is_ok());
    }

    #[test]
    fn identifies_dev_commands_without_exposing_other_arguments() {
        assert_eq!(
            dev_command("node /tools/pnpm.cjs run dev --host").as_deref(),
            Some("pnpm dev")
        );
        assert!(dev_command("echo pnpm dev").is_none());
        assert!(dev_command("node /tools/agent.js").is_none());
        assert!(snapshot().unwrap().contains_key(&std::process::id()));
    }
}
