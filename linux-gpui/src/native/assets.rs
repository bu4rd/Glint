use gpui::{AssetSource, SharedString};
use std::borrow::Cow;

const ICONS: [(&str, &str); 10] = [
    ("icons/heart.svg", include_str!("../../assets/icons/heart.svg")),
    ("icons/home.svg", include_str!("../../assets/icons/home.svg")),
    ("icons/music.svg", include_str!("../../assets/icons/music.svg")),
    ("icons/next.svg", include_str!("../../assets/icons/next.svg")),
    ("icons/pause.svg", include_str!("../../assets/icons/pause.svg")),
    ("icons/play.svg", include_str!("../../assets/icons/play.svg")),
    ("icons/playlist.svg", include_str!("../../assets/icons/playlist.svg")),
    ("icons/previous.svg", include_str!("../../assets/icons/previous.svg")),
    ("icons/search.svg", include_str!("../../assets/icons/search.svg")),
    ("icons/volume.svg", include_str!("../../assets/icons/volume.svg")),
];

pub struct Assets;

impl AssetSource for Assets {
    fn load(&self, path: &str) -> anyhow::Result<Option<Cow<'static, [u8]>>> {
        Ok(ICONS.iter().find(|(name, _)| *name == path).map(|(_, svg)| Cow::Borrowed(svg.as_bytes())))
    }

    fn list(&self, path: &str) -> anyhow::Result<Vec<SharedString>> {
        Ok(ICONS.iter().filter(|(name, _)| name.starts_with(path)).map(|(name, _)| SharedString::from(*name)).collect())
    }
}
