//! Small, typed subset of the existing SoloLab browser tools. All selectors
//! and input are sent as data. No script is supplied by the caller.
use super::*;
use crate::browser::context;

const STALE: &str = "元素引用已失效，请重新获取页面快照。";
const MISSING: &str = "未找到可见元素，请检查页面快照。";

impl Engine {
    pub(in crate::browser) async fn action(
        &'static self,
        tab: &str,
        tool: &str,
        args: &Value,
    ) -> Result<Value, String> {
        let id = key(tab)?;
        self.wait_ready(id, false).await?;
        let selector = args["selector"].as_str().unwrap_or_default();
        match tool {
            "browser_open" => {
                self.navigate(tab, args["url"].as_str().ok_or("请输入网址")?)
                    .await?;
                self.wait_loaded(tab).await?;
            }
            "browser_screenshot" => return Ok(json!(self.screenshot(tab, false).await?)),
            "browser_console" | "browser_network" => {
                let source = if tool == "browser_console" {
                    context::Source::Console
                } else {
                    context::Source::Network
                };
                return self.diagnostics(tab, source, args["errorsOnly"] == true, None);
            }
            "browser_press" => {
                let (down, up) = key_events(args["key"].as_str().ok_or("缺少按键")?)?;
                self.cdp(id, "Input.dispatchKeyEvent", down).await?;
                self.cdp(id, "Input.dispatchKeyEvent", up).await?;
            }
            "browser_scroll" => {
                let pixels = args["pixels"].as_i64().unwrap_or(600);
                let (dx, dy) = match args["direction"].as_str() {
                    Some("up") => (0, -pixels),
                    Some("down") => (0, pixels),
                    Some("left") => (-pixels, 0),
                    Some("right") => (pixels, 0),
                    _ => return Err("缺少方向".into()),
                };
                // A detached AppKit view may never acknowledge compositor
                // wheel events. Scroll its document without focusing the tab.
                let script = include_str!("scroll.js")
                    .replace("DELTA_X", &dx.to_string())
                    .replace("DELTA_Y", &dy.to_string());
                let offset = self.evaluate_isolated(id, &script).await?;
                let page = self.page(id)?;
                return Ok(
                    json!({"tabId":tab,"url":context::safe_url(&page.url),"success":true,
                    "scrollX":offset["x"],"scrollY":offset["y"]}),
                );
            }
            "browser_wait" => {
                tokio::time::timeout(Duration::from_secs(8), async {
                    loop {
                        match self.locate(id, selector, "visible").await {
                            Ok(_) => return Ok::<_, String>(()),
                            Err(e) if e == MISSING => {
                                tokio::time::sleep(Duration::from_millis(150)).await
                            }
                            Err(e) => return Err(e),
                        }
                    }
                })
                .await
                .map_err(|_| "等待元素出现超时".to_string())??;
            }
            "browser_click" => {
                let point = self.locate(id, selector, "click").await?;
                let x = point["x"].as_f64().ok_or(MISSING)?;
                let y = point["y"].as_f64().ok_or(MISSING)?;
                for (kind, buttons) in [("mousePressed", 1), ("mouseReleased", 0)] {
                    self.cdp(
                        id,
                        "Input.dispatchMouseEvent",
                        json!({"type":kind,"x":x,"y":y,
                        "button":"left","buttons":buttons,"clickCount":1}),
                    )
                    .await?;
                }
            }
            "browser_fill" => {
                self.locate(id, selector, "fill").await?;
                let text = args["text"].as_str().ok_or("缺少输入内容")?;
                if text.is_empty() {
                    let (down, up) = key_events("Backspace")?;
                    self.cdp(id, "Input.dispatchKeyEvent", down).await?;
                    self.cdp(id, "Input.dispatchKeyEvent", up).await?;
                } else {
                    self.cdp(id, "Input.insertText", json!({"text":text}))
                        .await?;
                }
            }
            _ => return Err("未知浏览器工具".into()),
        }
        let page = self.page(id)?;
        Ok(json!({"tabId":tab,"url":context::safe_url(&page.url),"success":true}))
    }

    async fn locate(
        &'static self,
        id: i32,
        selector: &str,
        operation: &str,
    ) -> Result<Value, String> {
        let mut target = if selector.starts_with("@e") {
            let state = self.state.lock().unwrap();
            let tab = state.tabs.get(&id).ok_or(GONE)?;
            let backend = tab.refs.get(selector).ok_or(STALE)?;
            json!({"backendNodeId":backend})
        } else {
            let doc = self.cdp(id, "DOM.getDocument", json!({"depth":0})).await?;
            let node = self
                .cdp(
                    id,
                    "DOM.querySelector",
                    json!({"nodeId":doc["root"]["nodeId"],"selector":selector}),
                )
                .await?;
            if !node["nodeId"].as_i64().is_some_and(|i| i > 0) {
                return Err(MISSING.into());
            }
            json!({"nodeId":node["nodeId"]})
        };
        target["objectGroup"] = json!("sololab-locate");
        let node = self
            .cdp(id, "DOM.resolveNode", target)
            .await
            .map_err(|_| STALE)?;
        let object_id = node["object"]["objectId"].as_str().ok_or(STALE)?;
        let result = self
            .cdp(
                id,
                "Runtime.callFunctionOn",
                json!({
                    "objectId":object_id,"functionDeclaration":include_str!("locate.js"),
                    "returnByValue":true,"arguments":[{"value":operation}]
                }),
            )
            .await;
        let _ = self
            .cdp(id, "Runtime.releaseObject", json!({"objectId":object_id}))
            .await;
        let value = result?["result"]["value"].take();
        if value == "obscured" {
            return Err("元素被遮挡，请检查页面后重试".into());
        }
        if value == "readonly" {
            return Err("该元素不可输入，请使用可编辑文本框".into());
        }
        if value.is_null() {
            return Err(MISSING.into());
        }
        Ok(value)
    }
}

fn key_events(input: &str) -> Result<(Value, Value), String> {
    let mut parts = input.split('+');
    let key = parts.next_back().ok_or("缺少按键")?;
    let mut modifiers = 0;
    for part in parts {
        modifiers |= match part.to_ascii_lowercase().as_str() {
            "alt" | "option" => 1,
            "ctrl" | "control" => 2,
            "meta" | "cmd" | "command" => 4,
            "shift" => 8,
            _ => return Err("不支持此修饰键".into()),
        };
    }
    let (code, vk, text) = match key {
        "Backspace" => (key.to_string(), 8, ""),
        "Tab" => (key.to_string(), 9, ""),
        "Enter" => (key.to_string(), 13, "\r"),
        "Escape" => (key.to_string(), 27, ""),
        "Space" | " " => ("Space".into(), 32, " "),
        "PageUp" => (key.to_string(), 33, ""),
        "PageDown" => (key.to_string(), 34, ""),
        "End" => (key.to_string(), 35, ""),
        "Home" => (key.to_string(), 36, ""),
        "ArrowLeft" => (key.to_string(), 37, ""),
        "ArrowUp" => (key.to_string(), 38, ""),
        "ArrowRight" => (key.to_string(), 39, ""),
        "ArrowDown" => (key.to_string(), 40, ""),
        "Delete" => (key.to_string(), 46, ""),
        _ if key.len() == 1 && key.is_ascii() => {
            let ch = key.as_bytes()[0].to_ascii_uppercase();
            let code = if ch.is_ascii_alphabetic() {
                format!("Key{}", ch as char)
            } else if ch.is_ascii_digit() {
                format!("Digit{}", ch as char)
            } else {
                String::new()
            };
            (code, ch, key)
        }
        _ => return Err("不支持此按键，请使用 Enter、Tab、方向键或单个字符".into()),
    };
    let key = if key == "Space" { " " } else { key };
    let mut down = json!({"key":key,"modifiers":modifiers,"windowsVirtualKeyCode":vk,"code":code});
    let mut up = down.clone();
    up["type"] = json!("keyUp");
    if text.is_empty() || modifiers & 7 != 0 {
        down["type"] = json!("rawKeyDown");
    } else {
        down["type"] = json!("keyDown");
        down["text"] = json!(text);
    }
    Ok((down, up))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keyboard_events_validate_modifiers_and_avoid_unintended_text() {
        let (down, up) = key_events("Shift+Tab").unwrap();
        assert_eq!(down["modifiers"], 8);
        assert!(down["text"].is_null());
        assert_eq!(up["type"], "keyUp");
        assert_eq!(key_events("Enter").unwrap().0["text"], "\r");
        assert!(key_events("invalid+Enter").is_err());
        assert!(key_events("Meta+x").unwrap().0["text"].is_null());
    }
}
