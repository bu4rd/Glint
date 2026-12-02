//! Telling whether two song listings are the same song (a Genius hit and a catalog row, a
//! SoundCloud upload and a YouTube Music song).

use regex::Regex;
use std::collections::HashSet;
use std::sync::LazyLock;

/// Lowercase letters and digits (Latin, Cyrillic, Japanese, Chinese), accents and punctuation gone.
pub fn normalize(s: &str) -> String {
    let lowered = s.to_lowercase().replace(['\u{2019}', '\''], "");
    let mut out = String::with_capacity(lowered.len());
    let mut space = false;
    for c in lowered.chars().flat_map(strip_accent) {
        let keep = c.is_ascii_alphanumeric()
            || ('\u{0400}'..='\u{04ff}').contains(&c)
            || ('\u{3040}'..='\u{30ff}').contains(&c)
            || ('\u{4e00}'..='\u{9fff}').contains(&c);
        if keep {
            if space && !out.is_empty() {
                out.push(' ');
            }
            space = false;
            out.push(c);
        } else {
            space = true;
        }
    }
    out
}

/// "é" → "e": the common Latin accents without a Unicode table.
fn strip_accent(c: char) -> std::iter::Once<char> {
    const FROM: &str = "àáâãäåèéêëìíîïòóôõöùúûüýÿñç";
    const TO: &str = "aaaaaaeeeeiiiiooooouuuuyync";
    let mapped = FROM.chars().position(|f| f == c).and_then(|i| TO.chars().nth(i)).unwrap_or(c);
    std::iter::once(mapped)
}

fn words(s: &str) -> Vec<String> {
    normalize(s).split(' ').filter(|w| !w.is_empty()).map(str::to_owned).collect()
}

/// Share of `query`'s words found in `text`, tolerant of small typos.
pub fn overlap(query: &str, text: &str) -> f64 {
    let q = words(query);
    if q.is_empty() {
        return 0.0;
    }
    let t: HashSet<String> = words(text).into_iter().collect();
    let long = |s: &str| s.chars().count() > 4;
    let near = |w: &String| t.contains(w) || (long(w) && t.iter().any(|x| long(x) && (x.starts_with(without_last(w)) || w.starts_with(without_last(x)))));
    q.iter().filter(|w| near(w)).count() as f64 / q.len() as f64
}

/// The word minus its last letter ("calories" → "calorie"): plurals and small typos still match.
fn without_last(s: &str) -> &str {
    s.char_indices().last().map_or(s, |(i, _)| &s[..i])
}

static TAILS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*[(\[].*?[)\]]").unwrap());
static DASH_TAIL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+-\s+.*$").unwrap());
static NOISY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)karaoke|instrumental|cover|nightcore|8d audio|sped up|slowed").unwrap());
static WANTS_EDIT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)slowed|sped|cover").unwrap());

/// The title without "(feat. …)", "(Taylor's Version)" or "- Remastered" tails.
pub fn core_title(t: &str) -> String {
    normalize(&DASH_TAIL.replace(&TAILS.replace_all(t, ""), ""))
}

/// How well a listing (`got`) matches the song we want. ≥ 4 is the same song.
pub fn score(want_title: &str, want_artist: &str, got_title: &str, got_artist: &str) -> f64 {
    let (want, got) = (core_title(want_title), core_title(got_title));
    let mut s = if got == want {
        3.0
    } else if !want.is_empty() && (got.contains(&want) || want.contains(&got)) {
        2.0
    } else {
        overlap(&want, &got) * 1.5
    };
    if overlap(want_artist, got_artist) >= 0.5 {
        s += 2.0;
    } else if normalize(got_title).contains(&normalize(want_artist)) {
        s += 1.0;
    }
    if NOISY.is_match(got_title) && !WANTS_EDIT.is_match(want_title) {
        s -= 1.5;
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_song() {
        assert!(score("Prom Queen", "Beach Bunny", "Prom Queen", "Beach Bunny") >= 4.0);
        assert!(score("Prom Queen", "Beach Bunny", "Prom Queen (Official Video)", "Beach Bunny") >= 4.0);
        assert!(score("Prom Queen", "Beach Bunny", "Prom Queen (Karaoke)", "Sing King") < 4.0);
        assert_eq!(core_title("Shake It Off (Taylor's Version)"), "shake it off");
    }
}
