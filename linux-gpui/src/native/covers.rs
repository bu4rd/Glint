use gpui::{Image, ImageFormat, SharedString};
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Default)]
pub struct Covers {
    loaded: HashMap<SharedString, Option<Arc<Image>>>,
}

impl Covers {
    pub fn get(&self, url: &SharedString) -> Option<Arc<Image>> {
        self.loaded.get(url).cloned().flatten()
    }

    pub fn claim(&mut self, url: &SharedString) -> bool {
        if self.loaded.contains_key(url) {
            return false;
        }
        self.loaded.insert(url.clone(), None);
        true
    }

    pub fn put(&mut self, url: SharedString, image: Option<Arc<Image>>) {
        self.loaded.insert(url, image);
    }
}

fn format_of(bytes: &[u8]) -> Option<ImageFormat> {
    match bytes {
        [0xff, 0xd8, ..] => Some(ImageFormat::Jpeg),
        [0x89, b'P', b'N', b'G', ..] => Some(ImageFormat::Png),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some(ImageFormat::Webp),
        [b'G', b'I', b'F', ..] => Some(ImageFormat::Gif),
        _ => None,
    }
}

pub async fn fetch(url: String) -> Option<Arc<Image>> {
    let bytes = glint_core::http::client().get(&url).send().await.ok()?.error_for_status().ok()?.bytes().await.ok()?;
    let format = format_of(&bytes)?;
    Some(Arc::new(Image::from_bytes(format, bytes.to_vec())))
}
