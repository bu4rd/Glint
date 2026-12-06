use glint_core::sources::RemoteTrack;
use gpui::SharedString;

#[derive(Clone, Debug, PartialEq)]
pub struct Song {
    pub id: SharedString,
    pub title: SharedString,
    pub artist: SharedString,
    pub album: SharedString,
    pub duration: f64,
    pub cover: Option<SharedString>,
}

impl From<RemoteTrack> for Song {
    fn from(t: RemoteTrack) -> Self {
        Self {
            id: t.id.into(),
            title: t.title.into(),
            artist: t.artist.into(),
            album: t.album.unwrap_or_default().into(),
            duration: t.duration,
            cover: t.cover.map(Into::into),
        }
    }
}

pub fn clock(secs: f64) -> String {
    let s = if secs.is_finite() { secs.max(0.0) as u64 } else { 0 };
    format!("{}:{:02}", s / 60, s % 60)
}
