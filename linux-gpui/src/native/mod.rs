mod app;
mod assets;
mod covers;
mod input;
mod library;
mod media;
mod player;
mod song;
mod theme;

use gpui::{px, size, App, AppContext, Application, Bounds, TitlebarOptions, WindowBounds, WindowOptions};

pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("glint_core=info,glint=info")).init();
    glint_core::host::spawn(glint_core::youtube::auth::restore());

    Application::new().with_assets(assets::Assets).run(|cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(1240.), px(800.)), cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            window_min_size: Some(size(px(820.), px(560.))),
            titlebar: Some(TitlebarOptions { title: Some("Glint".into()), ..Default::default() }),
            app_id: Some("glint".into()),
            ..Default::default()
        };
        if let Err(e) = cx.open_window(options, |window, cx| cx.new(|cx| app::Glint::new(window, cx))) {
            log::error!("opening the window failed: {e}");
            cx.quit();
        }
        cx.on_window_closed(|cx| cx.quit()).detach();
        cx.activate(true);
    });
}
