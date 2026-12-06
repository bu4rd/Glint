use glint_core::cache;
use glint_core::error::{Error, Result};
use glint_core::playback::{self, Resolved};
use std::path::{Path, PathBuf};

pub struct Media {
    pub uri: String,
    pub user_agent: Option<&'static str>,
}

impl Media {
    fn file(path: &Path) -> Result<Self> {
        let uri = url::Url::from_file_path(path).map_err(|_| Error::msg(format!("can't play {}", path.display())))?;
        Ok(Self { uri: uri.into(), user_agent: None })
    }
}

fn extension(mime: &str) -> &'static str {
    match mime {
        "audio/mpeg" => "mp3",
        "audio/mp4" | "audio/aac" => "m4a",
        "audio/ogg" => "ogg",
        _ => "webm",
    }
}

pub async fn resolve(id: String, file: Option<PathBuf>) -> Result<Media> {
    if let Some(path) = file.or_else(|| cache::get(&id).map(|c| c.path)) {
        return Media::file(&path);
    }
    match playback::resolve(&id, false).await {
        Ok(Resolved::Url { url, user_agent, .. }) => Ok(Media { uri: url, user_agent }),
        Ok(Resolved::Bytes { bytes, mime }) => {
            let path = std::env::temp_dir().join(format!("glint-{}.{}", id.replace(':', "-"), extension(&mime)));
            tokio::fs::write(&path, bytes.as_slice()).await?;
            Media::file(&path)
        }
        Err(e) => Err(Error::msg(playback::why(&id).unwrap_or_else(|| e.to_string()))),
    }
}
