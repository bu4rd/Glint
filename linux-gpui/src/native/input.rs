use super::theme;
use gpui::{div, prelude::*, svg, App, Context, EventEmitter, FocusHandle, Focusable, KeyDownEvent, MouseButton, SharedString, Window};

pub struct Submit(pub String);

pub struct TextInput {
    text: String,
    placeholder: SharedString,
    focus: FocusHandle,
}

impl EventEmitter<Submit> for TextInput {}

impl Focusable for TextInput {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl TextInput {
    pub fn new(placeholder: impl Into<SharedString>, cx: &mut Context<Self>) -> Self {
        Self { text: String::new(), placeholder: placeholder.into(), focus: cx.focus_handle() }
    }

    fn key(&mut self, event: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let key = &event.keystroke;
        let command = key.modifiers.control || key.modifiers.platform;
        match key.key.as_str() {
            "enter" => cx.emit(Submit(self.text.trim().to_owned())),
            "backspace" if command => self.text.clear(),
            "backspace" => {
                self.text.pop();
            }
            "escape" => self.text.clear(),
            "v" if command => {
                if let Some(text) = cx.read_from_clipboard().and_then(|c| c.text()) {
                    self.text.push_str(text.lines().next().unwrap_or_default());
                }
            }
            "tab" => return,
            _ if command => return,
            _ => match key.key_char.as_deref() {
                Some(c) if !c.chars().any(char::is_control) => self.text.push_str(c),
                _ => return,
            },
        }
        cx.stop_propagation();
        cx.notify();
    }
}

impl Render for TextInput {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let focused = self.focus.is_focused(window);
        let empty = self.text.is_empty();
        let shown: SharedString = match (empty, focused) {
            (true, _) => self.placeholder.clone(),
            (false, true) => format!("{}|", self.text).into(),
            (false, false) => self.text.clone().into(),
        };
        div()
            .id("search-input")
            .track_focus(&self.focus)
            .on_key_down(cx.listener(Self::key))
            .on_mouse_down(MouseButton::Left, cx.listener(|this, _, window, _| window.focus(&this.focus)))
            .flex()
            .items_center()
            .gap_2()
            .h_9()
            .w_96()
            .px_3()
            .rounded_full()
            .bg(theme::surface_2())
            .border_1()
            .border_color(if focused { theme::line_strong() } else { theme::line() })
            .text_sm()
            .cursor_text()
            .child(svg().path("icons/search.svg").size_4().flex_none().text_color(theme::muted()))
            .child(div().flex_1().overflow_hidden().whitespace_nowrap().text_color(if empty { theme::faint() } else { theme::fg() }).child(shown))
    }
}
