use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Cover {
    pub url: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Credit {
    pub id: Option<String>,
    pub name: String,
}

impl Credit {
    pub fn new(id: Option<String>, name: impl Into<String>) -> Self {
        Self { id, name: name.into() }
    }

    pub fn unknown() -> Self {
        Self::new(None, "Unknown Artist")
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct AlbumRef {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AudioVariant {
    MusicVideo,
    PremiumOnly,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artists: Vec<Credit>,
    pub duration_ms: u64,
    pub album: Option<AlbumRef>,
    pub cover: Option<Cover>,
    pub explicit: bool,
    pub audio_variant: Option<AudioVariant>,

    pub unavailable: bool,

    pub plays: Option<u64>,
}

impl Track {
    pub fn playable(&self) -> bool {
        !self.unavailable && self.audio_variant != Some(AudioVariant::PremiumOnly)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Hit {
    Track(Track),
    Artist { id: String, name: String, cover: Option<Cover> },
    Album { id: String, title: String, artists: Vec<Credit>, year: Option<i32>, cover: Option<Cover> },
    Playlist { id: String, title: String, author: Option<String>, cover: Option<Cover> },
}

impl Hit {
    pub fn key(&self) -> String {
        match self {
            Hit::Track(t) => format!("track:{}", t.id),
            Hit::Artist { id, .. } => format!("artist:{id}"),
            Hit::Album { id, .. } => format!("album:{id}"),
            Hit::Playlist { id, .. } => format!("playlist:{id}"),
        }
    }

    pub fn as_track(&self) -> Option<&Track> {
        match self {
            Hit::Track(t) => Some(t),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Release {
    pub id: String,
    pub title: String,
    pub year: Option<i32>,
    pub cover: Option<Cover>,

    pub kind: Option<&'static str>,
}

#[derive(Debug, Clone, Default)]
pub struct ArtistPage {
    pub id: String,
    pub name: String,
    pub cover: Option<Cover>,
    pub monthly_listeners: Option<String>,
    pub followers: Option<u64>,
    pub bio: Option<String>,
    pub verified: bool,
    pub banner: Option<String>,
    pub tracks: Vec<Track>,
    pub albums: Vec<Release>,
    pub singles: Vec<Release>,
}

#[derive(Debug, Clone, Default)]
pub struct Collection {
    pub id: String,
    pub title: String,
    pub artists: Vec<Credit>,
    pub author: Option<String>,
    pub description: Option<String>,
    pub year: Option<i32>,
    pub cover: Option<Cover>,
    pub track_count: Option<u32>,
    pub tracks: Vec<Track>,
}
