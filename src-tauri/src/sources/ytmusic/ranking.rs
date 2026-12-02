//! How well a search hit matches the query, and which videos are noise (reactions, covers…).

const STOP_WORDS: &[&str] = &[
    "the",
    "a",
    "an",
    "of",
    "in",
    "on",
    "to",
    "and",
    "or",
    "feat",
    "ft",
    "official",
    "audio",
    "video",
    "music",
    "lyrics",
    "и",
    "в",
    "на",
    "с",
    "со",
    "к",
    "по",
    "о",
    "об",
    "из",
    "клип",
    "трек",
    "песня",
];

const JUNK: &[&str] = &[
    "reaction",
    "reacts",
    "reacting",
    "first time hearing",
    "first time listening",
    "first time reacting",
    "tutorial",
    "how to play",
    "guitar lesson",
    "bass lesson",
    "drum lesson",
    "piano tutorial",
    "sheet music",
    "synthesia",
    "guitar tab",
    "bass tab",
    "drum tab",
    "drum cover",
    "guitar cover",
    "bass cover",
    "fingerstyle",
    "choreography",
    "dance cover",
    "dance practice",
    "dance video",
    "unboxing",
    "review",
    "podcast",
    "interview",
    "full episode",
    "1 hour loop",
    "10 hours",
    "1 hour version",
    "top 10",
    "top 20",
    "top 50",
    "all songs compilation",
    "playlist",
    "full album",
    "album stream",
    "greatest hits",
    "discography",
    "реакция",
    "реакции",
    "реакцию",
    "реагирует",
    "разбор",
    "как играть",
    "ноты",
    "обучение",
    "гитарный кавер",
    "бас кавер",
    "барабанный кавер",
    "интервью",
    "подкаст",
    "обзор",
    "плейлист",
    "полный альбом",
    "дискография",
    "все песни",
];

const MODS: &[&str] = &["nightcore", "slowed", "reverb", "sped up", "speed up", "bass boosted", "8d audio", "замедленная", "замедленный", "реверб"];

pub fn normalize(value: &str) -> String {
    let lowered = value.to_lowercase().replace('ё', "е").replace('!', "i").replace('$', "s");
    let spaced: String = lowered.chars().map(|c| if "()[]-–—_\"'?.,:;/\\|#".contains(c) { ' ' } else { c }).collect();
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn tokens(query: &str) -> Vec<String> {
    normalize(query).split(' ').filter(|w| !w.is_empty() && !STOP_WORDS.contains(w)).map(str::to_owned).collect()
}

/// A video that isn't the song itself (a reaction, a lesson, a slowed edit nobody asked for).
pub fn is_junk_video(title: &str, query: &str) -> bool {
    let (t, q) = (normalize(title), normalize(query));
    if JUNK.iter().any(|p| t.contains(p) && !q.contains(p)) {
        return true;
    }
    let wants_mod = MODS.iter().any(|m| q.contains(m));
    !wants_mod && MODS.iter().any(|m| t.contains(m))
}

/// Most words of the query are in the title or artists.
pub fn matches_well(query: &str, title: &str, artists: &[String]) -> bool {
    let words = tokens(query);
    if words.is_empty() {
        return true;
    }
    let combined = normalize(&format!("{title} {}", artists.join(" ")));
    let matched = words.iter().filter(|w| combined.contains(w.as_str())).count();
    let needed = if words.len() <= 2 { words.len() } else { (words.len() as f64 * 0.75).ceil() as usize };
    matched >= needed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn junk() {
        assert!(is_junk_video("Prom Queen REACTION", "prom queen"));
        assert!(is_junk_video("Prom Queen (slowed + reverb)", "prom queen"));
        assert!(!is_junk_video("Prom Queen (slowed)", "prom queen slowed"));
        assert!(matches_well("prom queen beach bunny", "Prom Queen", &["Beach Bunny".into()]));
    }
}
