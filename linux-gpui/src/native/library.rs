use super::song::Song;
use glint_core::{paths, store};
use gpui::SharedString;
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Deserialize)]
struct Stored {
    id: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    artist: Option<String>,
    #[serde(default)]
    album: Option<String>,
    #[serde(default)]
    duration: Option<f64>,
    #[serde(default)]
    cover: Option<String>,
}

impl From<Stored> for Song {
    fn from(t: Stored) -> Self {
        Self {
            id: t.id.into(),
            title: t.title.unwrap_or_default().into(),
            artist: t.artist.unwrap_or_default().into(),
            album: t.album.unwrap_or_default().into(),
            duration: t.duration.unwrap_or_default(),
            cover: t.cover.filter(|c| c.starts_with("http")).map(Into::into),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredPlaylist {
    name: String,
    #[serde(default)]
    track_ids: Vec<String>,
    #[serde(default)]
    cover: Option<String>,
}

#[derive(Deserialize)]
struct Played {
    id: String,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct State {
    tracks: Vec<Value>,
    playlists: Vec<StoredPlaylist>,
    liked: Vec<String>,
    remote: HashMap<String, Value>,
    history: Vec<Played>,
}

#[derive(Deserialize)]
struct Persisted {
    #[serde(default)]
    state: State,
}

pub struct Playlist {
    pub name: SharedString,
    pub cover: Option<SharedString>,
    pub songs: Vec<Song>,
}

#[derive(Default)]
pub struct Library {
    pub liked: Vec<Song>,
    pub playlists: Vec<Playlist>,
    pub recent: Vec<Song>,
    files: HashMap<String, PathBuf>,
}

impl Library {
    pub fn load() -> Self {
        let state = store::load().get("glint-library").and_then(|raw| serde_json::from_str::<Persisted>(raw).ok()).map(|p| p.state).unwrap_or_default();
        let known: HashMap<String, Song> = state
            .remote
            .into_values()
            .chain(state.tracks)
            .filter_map(|v| serde_json::from_value::<Stored>(v).ok())
            .map(|t| (t.id.clone(), Song::from(t)))
            .collect();
        let pick = |ids: &mut dyn Iterator<Item = &String>| ids.filter_map(|id| known.get(id).cloned()).collect::<Vec<_>>();
        let playlists = state
            .playlists
            .into_iter()
            .map(|p| {
                let songs = pick(&mut p.track_ids.iter());
                let cover = p.cover.filter(|c| c.starts_with("http")).map(SharedString::from).or_else(|| songs.iter().find_map(|s| s.cover.clone()));
                Playlist { name: p.name.into(), cover, songs }
            })
            .collect();
        let files = std::fs::read_to_string(paths::data_dir().join("library").join("index.json"))
            .ok()
            .and_then(|t| serde_json::from_str::<HashMap<String, String>>(&t).ok())
            .unwrap_or_default()
            .into_iter()
            .map(|(id, path)| (id, PathBuf::from(path)))
            .collect();
        Self {
            liked: pick(&mut state.liked.iter()),
            recent: pick(&mut state.history.iter().map(|h| &h.id).take(24)),
            playlists,
            files,
        }
    }

    pub fn file_of(&self, id: &str) -> Option<PathBuf> {
        self.files.get(id).filter(|p| p.exists()).cloned()
    }
}
