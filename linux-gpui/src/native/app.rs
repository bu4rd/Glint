use super::covers::{self, Covers};
use super::input::{Submit, TextInput};
use super::library::Library;
use super::media;
use super::player::{Player, Signal};
use super::song::{clock, Song};
use super::theme;
use glint_core::host;
use glint_core::playback;
use glint_core::sources::{self, Scope};
use gpui::{
    canvas, div, img, prelude::*, px, relative, svg, uniform_list, AnyElement, Bounds, ClickEvent, Context, Entity, Focusable, Image, MouseButton, MouseDownEvent, MouseMoveEvent, Pixels,
    SharedString, Subscription, Task, Window,
};
use std::cell::Cell;
use std::ops::Range;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

#[derive(Clone, Copy, PartialEq)]
enum Page {
    Home,
    Search,
    Liked,
    Playlist(usize),
}

enum Results {
    Idle,
    Loading,
    Ready(Vec<Song>),
    Failed(SharedString),
}

type Bar = Rc<Cell<Bounds<Pixels>>>;

pub struct Glint {
    page: Page,
    search: Entity<TextInput>,
    query: String,
    results: Results,
    library: Library,
    covers: Covers,
    player: Option<Player>,
    queue: Vec<Song>,
    current: Option<usize>,
    playing: bool,
    loading: bool,
    position: f64,
    duration: f64,
    volume: f32,
    notice: Option<SharedString>,
    ticket: u64,
    seek_bar: Bar,
    volume_bar: Bar,
    _search_submit: Subscription,
    _ticker: Task<()>,
}

fn fraction(bounds: Bounds<Pixels>, x: Pixels) -> f32 {
    if bounds.size.width <= px(0.) {
        return 0.;
    }
    ((x - bounds.origin.x) / bounds.size.width).clamp(0., 1.)
}

fn failure(e: impl ToString) -> SharedString {
    e.to_string().into()
}

impl Glint {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| TextInput::new("What do you want to play?", cx));
        let search_submit = cx.subscribe(&search, |this, _, Submit(query), cx| this.run_search(query.clone(), cx));
        let ticker = cx.spawn(async move |this, cx| loop {
            cx.background_executor().timer(Duration::from_millis(250)).await;
            if this.update(cx, |this, cx| this.tick(cx)).is_err() {
                break;
            }
        });
        let (player, notice) = match Player::new() {
            Ok(p) => (Some(p), None),
            Err(e) => (None, Some(failure(format!("Audio is off: {e}. Install GStreamer and its good, bad and libav plugins.")))),
        };
        window.focus(&search.focus_handle(cx));
        Self {
            page: Page::Home,
            search,
            query: String::new(),
            results: Results::Idle,
            library: Library::load(),
            covers: Covers::default(),
            player,
            queue: Vec::new(),
            current: None,
            playing: false,
            loading: false,
            position: 0.,
            duration: 0.,
            volume: 0.8,
            notice,
            ticket: 0,
            seek_bar: Bar::default(),
            volume_bar: Bar::default(),
            _search_submit: search_submit,
            _ticker: ticker,
        }
    }

    fn go(&mut self, page: Page, cx: &mut Context<Self>) {
        self.page = page;
        cx.notify();
    }

    fn run_search(&mut self, query: String, cx: &mut Context<Self>) {
        if query.is_empty() {
            return;
        }
        self.page = Page::Search;
        self.results = Results::Loading;
        self.query = query.clone();
        cx.notify();
        let asked = query.clone();
        let task = host::spawn(async move { sources::search(&asked, Scope::All).await.map(|a| a.tracks) });
        cx.spawn(async move |this, cx| {
            let found = match task.await {
                Ok(Ok(tracks)) => Results::Ready(tracks.into_iter().map(Song::from).collect()),
                Ok(Err(e)) => Results::Failed(failure(e)),
                Err(e) => Results::Failed(failure(e)),
            };
            let _ = this.update(cx, |this, cx| {
                if this.query == query {
                    this.results = found;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    fn songs(&self) -> &[Song] {
        match self.page {
            Page::Home => &self.library.recent,
            Page::Search => match &self.results {
                Results::Ready(songs) => songs,
                _ => &[],
            },
            Page::Liked => &self.library.liked,
            Page::Playlist(i) => self.library.playlists.get(i).map(|p| p.songs.as_slice()).unwrap_or_default(),
        }
    }

    fn play_from(&mut self, songs: Vec<Song>, index: usize, cx: &mut Context<Self>) {
        self.queue = songs;
        self.start(index, cx);
    }

    fn start(&mut self, index: usize, cx: &mut Context<Self>) {
        let Some(song) = self.queue.get(index).cloned() else { return };
        self.current = Some(index);
        self.position = 0.;
        self.duration = song.duration;
        self.loading = true;
        self.playing = true;
        self.ticket += 1;
        let ticket = self.ticket;
        if let Some(p) = &self.player {
            p.stop();
        }
        let task = host::spawn(media::resolve(song.id.to_string(), self.library.file_of(&song.id)));
        cx.spawn(async move |this, cx| {
            let media = match task.await {
                Ok(m) => m.map_err(failure),
                Err(e) => Err(failure(e)),
            };
            let _ = this.update(cx, |this, cx| {
                if this.ticket != ticket {
                    return;
                }
                this.loading = false;
                match (media, &this.player) {
                    (Ok(m), Some(p)) => {
                        p.set_volume(this.volume);
                        p.load(&m);
                        playback::prefetch(&song.id);
                    }
                    (Ok(_), None) => this.playing = false,
                    (Err(e), _) => {
                        this.playing = false;
                        this.notify(format!("Couldn't play {}: {e}", song.title), cx);
                    }
                }
                cx.notify();
            });
        })
        .detach();
        if let Some(next) = self.queue.get(index + 1) {
            playback::warm(&next.id);
        }
        cx.notify();
    }

    fn notify(&mut self, message: String, cx: &mut Context<Self>) {
        self.notice = Some(message.into());
        let shown = self.notice.clone();
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_secs(5)).await;
            let _ = this.update(cx, |this, cx| {
                if this.notice == shown {
                    this.notice = None;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    fn toggle(&mut self, cx: &mut Context<Self>) {
        if self.current.is_none() {
            return;
        }
        self.playing = !self.playing;
        if let Some(p) = &self.player {
            p.set_playing(self.playing);
        }
        cx.notify();
    }

    fn next(&mut self, cx: &mut Context<Self>) {
        match self.current {
            Some(i) if i + 1 < self.queue.len() => self.start(i + 1, cx),
            _ => {
                self.playing = false;
                if let Some(p) = &self.player {
                    p.set_playing(false);
                }
                cx.notify();
            }
        }
    }

    fn previous(&mut self, cx: &mut Context<Self>) {
        match self.current {
            Some(i) if i > 0 && self.position < 3. => self.start(i - 1, cx),
            Some(_) => self.seek(0., cx),
            None => {}
        }
    }

    fn seek(&mut self, secs: f64, cx: &mut Context<Self>) {
        self.position = secs;
        if let Some(p) = &self.player {
            p.seek(secs);
        }
        cx.notify();
    }

    fn set_volume(&mut self, volume: f32, cx: &mut Context<Self>) {
        self.volume = volume;
        if let Some(p) = &self.player {
            p.set_volume(volume);
        }
        cx.notify();
    }

    fn tick(&mut self, cx: &mut Context<Self>) {
        if self.loading || self.current.is_none() {
            return;
        }
        let Some((signal, position, duration)) = self.player.as_ref().map(|p| (p.poll(), p.position(), p.duration())) else { return };
        match signal {
            Some(Signal::Ended) => return self.next(cx),
            Some(Signal::Failed(e)) => {
                self.playing = false;
                self.notify(format!("Playback stopped: {e}"), cx);
            }
            None => {}
        }
        if let Some(position) = position {
            self.position = position;
        }
        if let Some(duration) = duration.filter(|d| *d > 0.) {
            self.duration = duration;
        }
        if self.playing {
            cx.notify();
        }
    }

    fn cover(&mut self, url: Option<&SharedString>, cx: &mut Context<Self>) -> Option<Arc<Image>> {
        let url = url?.clone();
        if self.covers.claim(&url) {
            let task = host::spawn(covers::fetch(url.to_string()));
            let key = url.clone();
            cx.spawn(async move |this, cx| {
                let image = task.await.ok().flatten();
                let _ = this.update(cx, |this, cx| {
                    this.covers.put(key, image);
                    cx.notify();
                });
            })
            .detach();
        }
        self.covers.get(&url)
    }

    fn artwork(&mut self, url: Option<&SharedString>, size: Pixels, rounded: Pixels, cx: &mut Context<Self>) -> AnyElement {
        let frame = div().flex_none().size(size).rounded(rounded).overflow_hidden().bg(theme::surface_2());
        match self.cover(url, cx) {
            Some(image) => frame.child(img(image).size_full()).into_any_element(),
            None => frame
                .flex()
                .items_center()
                .justify_center()
                .child(svg().path("icons/music.svg").size(size * 0.4).text_color(theme::faint()))
                .into_any_element(),
        }
    }

    fn nav(&self, id: &'static str, icon: &'static str, label: impl Into<SharedString>, page: Page, cx: &mut Context<Self>) -> impl IntoElement {
        let active = self.page == page;
        let color = if active { theme::fg() } else { theme::muted() };
        div()
            .id(id)
            .flex()
            .items_center()
            .gap_3()
            .h_9()
            .px_3()
            .rounded_lg()
            .cursor_pointer()
            .text_sm()
            .text_color(color)
            .when(active, |d| d.bg(theme::surface_2()))
            .hover(|s| s.bg(theme::surface()))
            .child(svg().path(icon).size_4().flex_none().text_color(color))
            .child(div().overflow_hidden().whitespace_nowrap().text_ellipsis().child(label.into()))
            .on_click(cx.listener(move |this, _, _, cx| this.go(page, cx)))
    }

    fn sidebar(&mut self, cx: &mut Context<Self>) -> impl IntoElement {
        let playlists: Vec<AnyElement> = (0..self.library.playlists.len())
            .map(|i| {
                let page = Page::Playlist(i);
                let active = self.page == page;
                let name = self.library.playlists[i].name.clone();
                let cover = self.library.playlists[i].cover.clone();
                let count = self.library.playlists[i].songs.len();
                div()
                    .id(("playlist", i))
                    .flex()
                    .items_center()
                    .gap_3()
                    .p_1p5()
                    .rounded_lg()
                    .cursor_pointer()
                    .when(active, |d| d.bg(theme::surface_2()))
                    .hover(|s| s.bg(theme::surface()))
                    .child(self.artwork(cover.as_ref(), px(36.), px(6.), cx))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .overflow_hidden()
                            .child(div().text_sm().whitespace_nowrap().text_ellipsis().text_color(if active { theme::fg() } else { theme::muted() }).child(name))
                            .child(div().text_xs().text_color(theme::faint()).child(format!("{count} songs"))),
                    )
                    .on_click(cx.listener(move |this, _, _, cx| this.go(page, cx)))
                    .into_any_element()
            })
            .collect();
        let liked = format!("Liked songs · {}", self.library.liked.len());
        div()
            .flex()
            .flex_col()
            .flex_none()
            .w_64()
            .h_full()
            .p_3()
            .gap_1()
            .bg(theme::panel())
            .border_r_1()
            .border_color(theme::line())
            .child(div().px_3().pt_2().pb_4().text_xl().font_weight(gpui::FontWeight::BOLD).text_color(theme::accent()).child("Glint"))
            .child(self.nav("nav-home", "icons/home.svg", "Home", Page::Home, cx))
            .child(self.nav("nav-search", "icons/search.svg", "Search", Page::Search, cx))
            .child(div().px_3().pt_5().pb_2().text_xs().text_color(theme::faint()).child("YOUR LIBRARY"))
            .child(self.nav("nav-liked", "icons/heart.svg", liked, Page::Liked, cx))
            .child(div().id("playlists").flex().flex_col().gap_0p5().flex_1().min_h_0().overflow_y_scroll().children(playlists))
    }

    fn row(&mut self, index: usize, song: Song, cx: &mut Context<Self>) -> AnyElement {
        let current = self.current.and_then(|i| self.queue.get(i)).is_some_and(|s| s.id == song.id);
        div()
            .id(("song", index))
            .flex()
            .items_center()
            .gap_3()
            .h(px(56.))
            .px_3()
            .rounded_lg()
            .cursor_pointer()
            .hover(|s| s.bg(theme::surface()))
            .child(div().w_6().flex_none().text_xs().text_color(theme::faint()).child((index + 1).to_string()))
            .child(self.artwork(song.cover.as_ref(), px(40.), px(6.), cx))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .child(div().text_sm().whitespace_nowrap().text_ellipsis().text_color(if current { theme::accent() } else { theme::fg() }).child(song.title.clone()))
                    .child(div().text_xs().whitespace_nowrap().text_ellipsis().text_color(theme::muted()).child(song.artist.clone())),
            )
            .child(div().w_1_4().flex_none().text_xs().whitespace_nowrap().text_ellipsis().text_color(theme::muted()).child(song.album.clone()))
            .child(div().w_12().flex_none().text_xs().text_color(theme::muted()).child(clock(song.duration)))
            .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                let songs = this.songs().to_vec();
                this.play_from(songs, index, cx);
            }))
            .into_any_element()
    }

    fn song_list(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let key = match self.page {
            Page::Home => 0,
            Page::Search => 1,
            Page::Liked => 2,
            Page::Playlist(i) => 3 + i,
        };
        uniform_list(
            ("songs", key),
            self.songs().len(),
            cx.processor(|this, range: Range<usize>, _window, cx| {
                let songs = this.songs()[range.clone()].to_vec();
                range.zip(songs).map(|(i, song)| this.row(i, song, cx)).collect::<Vec<_>>()
            }),
        )
        .flex_1()
        .min_h_0()
    }

    fn header(title: impl Into<SharedString>, sub: impl Into<SharedString>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .gap_1()
            .px_3()
            .pb_4()
            .child(div().text_2xl().font_weight(gpui::FontWeight::BOLD).child(title.into()))
            .child(div().text_sm().text_color(theme::muted()).child(sub.into()))
    }

    fn message(text: impl Into<SharedString>) -> impl IntoElement {
        div().flex_1().flex().items_center().justify_center().text_sm().text_color(theme::muted()).child(text.into())
    }

    fn card(&mut self, id: (&'static str, usize), cover: Option<SharedString>, title: SharedString, sub: SharedString, cx: &mut Context<Self>) -> Stateful {
        div()
            .id(id)
            .flex()
            .flex_col()
            .gap_2()
            .w_40()
            .p_2()
            .rounded_xl()
            .cursor_pointer()
            .hover(|s| s.bg(theme::surface()))
            .child(self.artwork(cover.as_ref(), px(144.), px(10.), cx))
            .child(div().text_sm().whitespace_nowrap().text_ellipsis().child(title))
            .child(div().text_xs().whitespace_nowrap().text_ellipsis().text_color(theme::muted()).child(sub))
    }

    fn home(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let recent: Vec<AnyElement> = self
            .library
            .recent
            .clone()
            .into_iter()
            .take(12)
            .enumerate()
            .map(|(i, s)| {
                self.card(("recent", i), s.cover.clone(), s.title.clone(), s.artist.clone(), cx)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        let songs = this.library.recent.clone();
                        this.play_from(songs, i, cx);
                    }))
                    .into_any_element()
            })
            .collect();
        let playlists: Vec<AnyElement> = (0..self.library.playlists.len())
            .map(|i| {
                let p = &self.library.playlists[i];
                let (cover, name, sub) = (p.cover.clone(), p.name.clone(), SharedString::from(format!("{} songs", p.songs.len())));
                self.card(("home-playlist", i), cover, name, sub, cx).on_click(cx.listener(move |this, _, _, cx| this.go(Page::Playlist(i), cx))).into_any_element()
            })
            .collect();
        let section = |title: &'static str, cards: Vec<AnyElement>| {
            div()
                .flex()
                .flex_col()
                .gap_2()
                .child(div().px_2().text_lg().font_weight(gpui::FontWeight::SEMIBOLD).child(title))
                .child(div().flex().flex_wrap().children(cards))
        };
        let empty = recent.is_empty() && playlists.is_empty();
        div()
            .id("home")
            .flex()
            .flex_col()
            .gap_8()
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .child(Self::header("Home", "Your library, played natively."))
            .when(empty, |d| d.child(Self::message("Search for a song to start listening.")))
            .when(!recent.is_empty(), |d| d.child(section("Recently played", recent)))
            .when(!playlists.is_empty(), |d| d.child(section("Your playlists", playlists)))
            .into_any_element()
    }

    fn content(&mut self, cx: &mut Context<Self>) -> AnyElement {
        match self.page {
            Page::Home => self.home(cx),
            Page::Search => {
                let body = match &self.results {
                    Results::Idle => Self::message("Type a song, artist or link and press Enter.").into_any_element(),
                    Results::Loading => Self::message("Searching YouTube Music and SoundCloud…").into_any_element(),
                    Results::Failed(e) => Self::message(e.clone()).into_any_element(),
                    Results::Ready(songs) if songs.is_empty() => Self::message("Nothing found.").into_any_element(),
                    Results::Ready(_) => self.song_list(cx).into_any_element(),
                };
                let sub = if self.query.is_empty() { String::from("YouTube Music and SoundCloud") } else { format!("Results for “{}”", self.query) };
                div().flex().flex_col().flex_1().min_h_0().child(Self::header("Search", sub)).child(body).into_any_element()
            }
            Page::Liked => {
                let count = self.library.liked.len();
                let body = if count == 0 { Self::message("Songs you like in Glint show up here.").into_any_element() } else { self.song_list(cx).into_any_element() };
                div().flex().flex_col().flex_1().min_h_0().child(Self::header("Liked songs", format!("{count} songs"))).child(body).into_any_element()
            }
            Page::Playlist(i) => {
                let Some(p) = self.library.playlists.get(i) else { return Self::message("This playlist is gone.").into_any_element() };
                let (name, count) = (p.name.clone(), p.songs.len());
                let body = if count == 0 { Self::message("This playlist is empty.").into_any_element() } else { self.song_list(cx).into_any_element() };
                div().flex().flex_col().flex_1().min_h_0().child(Self::header(name, format!("{count} songs"))).child(body).into_any_element()
            }
        }
    }

    fn icon_button(id: &'static str, icon: &'static str, enabled: bool, cx: &mut Context<Self>, action: fn(&mut Self, &mut Context<Self>)) -> impl IntoElement {
        div()
            .id(id)
            .flex()
            .items_center()
            .justify_center()
            .size_8()
            .rounded_full()
            .when(enabled, |d| d.cursor_pointer().hover(|s| s.bg(theme::surface_2())))
            .child(svg().path(icon).size_4().text_color(if enabled { theme::fg() } else { theme::faint() }))
            .on_click(cx.listener(move |this, _, _, cx| action(this, cx)))
    }

    fn slider(id: &'static str, value: f32, bar: &Bar, cx: &mut Context<Self>, pick: fn(&mut Self, f32, &mut Context<Self>)) -> impl IntoElement {
        let (paint, down, drag) = (bar.clone(), bar.clone(), bar.clone());
        div()
            .id(id)
            .relative()
            .flex()
            .items_center()
            .h_4()
            .cursor_pointer()
            .child(canvas(move |bounds, _, _| paint.set(bounds), |_, _, _, _| {}).absolute().size_full())
            .child(div().w_full().h_1().rounded_full().bg(theme::line_strong()).child(div().h_full().rounded_full().bg(theme::fg()).w(relative(value.clamp(0., 1.)))))
            .on_mouse_down(MouseButton::Left, cx.listener(move |this, e: &MouseDownEvent, _, cx| pick(this, fraction(down.get(), e.position.x), cx)))
            .on_mouse_move(cx.listener(move |this, e: &MouseMoveEvent, _, cx| {
                if e.pressed_button == Some(MouseButton::Left) {
                    pick(this, fraction(drag.get(), e.position.x), cx);
                }
            }))
    }

    fn player_bar(&mut self, cx: &mut Context<Self>) -> impl IntoElement {
        let song = self.current.and_then(|i| self.queue.get(i)).cloned();
        let has_song = song.is_some();
        let progress = if self.duration > 0. { (self.position / self.duration) as f32 } else { 0. };
        let now = match &song {
            Some(s) => div()
                .flex()
                .items_center()
                .gap_3()
                .min_w_0()
                .child(self.artwork(s.cover.as_ref(), px(48.), px(6.), cx))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .min_w_0()
                        .child(div().text_sm().whitespace_nowrap().text_ellipsis().child(s.title.clone()))
                        .child(div().text_xs().whitespace_nowrap().text_ellipsis().text_color(theme::muted()).child(if self.loading { SharedString::from("Loading…") } else { s.artist.clone() })),
                ),
            None => div().text_sm().text_color(theme::faint()).child("Nothing playing"),
        };
        let play_icon = if self.playing { "icons/pause.svg" } else { "icons/play.svg" };
        div()
            .flex()
            .flex_none()
            .items_center()
            .h_20()
            .px_4()
            .gap_4()
            .bg(theme::panel())
            .border_t_1()
            .border_color(theme::line())
            .child(div().w_72().flex_none().overflow_hidden().child(now))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .items_center()
                    .gap_1()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap_3()
                            .child(Self::icon_button("previous", "icons/previous.svg", has_song, cx, Self::previous))
                            .child(
                                div()
                                    .id("play")
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size_9()
                                    .rounded_full()
                                    .bg(if has_song { theme::fg() } else { theme::faint() })
                                    .cursor_pointer()
                                    .child(svg().path(play_icon).size_4().text_color(theme::bg()))
                                    .on_click(cx.listener(|this, _, _, cx| this.toggle(cx))),
                            )
                            .child(Self::icon_button("next", "icons/next.svg", has_song, cx, Self::next)),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap_2()
                            .w_full()
                            .max_w(px(640.))
                            .text_xs()
                            .text_color(theme::muted())
                            .child(div().w_10().flex_none().text_right().child(clock(self.position)))
                            .child(div().flex_1().child(Self::slider("seek", progress, &self.seek_bar, cx, |this, f, cx| {
                                if this.duration > 0. {
                                    this.seek(f64::from(f) * this.duration, cx);
                                }
                            })))
                            .child(div().w_10().flex_none().child(clock(self.duration))),
                    ),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_end()
                    .gap_2()
                    .w_72()
                    .flex_none()
                    .child(svg().path("icons/volume.svg").size_4().text_color(theme::muted()))
                    .child(div().w_32().child(Self::slider("volume", self.volume, &self.volume_bar, cx, Self::set_volume))),
            )
    }
}

type Stateful = gpui::Stateful<gpui::Div>;

impl Render for Glint {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let notice = self.notice.clone();
        div()
            .relative()
            .flex()
            .flex_col()
            .size_full()
            .bg(theme::bg())
            .text_color(theme::fg())
            .child(
                div().flex().flex_1().min_h_0().child(self.sidebar(cx)).child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .px_5()
                        .pt_4()
                        .gap_4()
                        .child(div().flex().child(self.search.clone()))
                        .child(self.content(cx)),
                ),
            )
            .child(self.player_bar(cx))
            .when_some(notice, |d, text| {
                d.child(
                    div()
                        .absolute()
                        .bottom(px(96.))
                        .left_0()
                        .right_0()
                        .flex()
                        .justify_center()
                        .child(div().px_4().py_2().rounded_lg().bg(theme::surface_2()).border_1().border_color(theme::line_strong()).text_sm().child(text)),
                )
            })
    }
}
