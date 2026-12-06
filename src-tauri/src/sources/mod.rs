pub mod import;
pub mod lyrics;

pub use glint_core::sources::*;

use glint_core::error::Result;
use std::collections::HashSet;
use tauri::AppHandle;

pub async fn smart_search(app: &AppHandle, query: &str, scope: Scope) -> Result<SearchAnswer> {
    let q = query.trim();
    let is_link = q.starts_with("http") || q.contains("youtu") || q.contains("soundcloud.com");
    let (answer, hits) = tokio::join!(search(q, scope), async {
        if !is_link && lyrics::looks_like_lyrics(q) {
            lyrics::search(app, q).await
        } else {
            vec![]
        }
    });
    let mut answer = answer?;
    let good: Vec<_> = hits.into_iter().filter(|h| h.score >= 0.5).take(3).collect();
    if good.is_empty() {
        return Ok(answer);
    }
    let found = futures_util::future::join_all(good.iter().map(|h| playable_for(h, &answer.tracks, scope))).await;
    let mut seen = HashSet::new();
    let matches: Vec<LyricMatch> = found.into_iter().flatten().filter(|m| seen.insert(m.track.id.clone())).collect();
    if matches.is_empty() {
        return Ok(answer);
    }
    let first: HashSet<String> = matches.iter().map(|m| m.track.id.clone()).collect();
    let mut tracks: Vec<RemoteTrack> = matches.iter().map(|m| m.track.clone()).collect();
    tracks.extend(answer.tracks.into_iter().filter(|t| !first.contains(&t.id)));
    answer.tracks = tracks;
    answer.lyrics = Some(matches);
    Ok(answer)
}

fn best_of(hit: &lyrics::LyricHit, list: &[RemoteTrack]) -> Option<(RemoteTrack, f64)> {
    list.iter().map(|t| (t.clone(), matching::score(&hit.title, &hit.artist, &t.title, &t.artist))).max_by(|a, b| a.1.total_cmp(&b.1))
}

async fn playable_for(hit: &lyrics::LyricHit, known: &[RemoteTrack], scope: Scope) -> Option<LyricMatch> {
    let allowed = |t: &RemoteTrack| scope == Scope::All || (scope == Scope::Youtube) == (t.source == Source::Youtube);
    let known: Vec<RemoteTrack> = known.iter().filter(|t| allowed(t)).cloned().collect();
    let mut pick = best_of(hit, &known);
    if pick.as_ref().is_none_or(|(_, s)| *s < 4.0) {
        let more = search(&format!("{} {}", hit.title, hit.artist), scope).await.ok()?;
        let more: Vec<RemoteTrack> = more.tracks.into_iter().take(8).collect();
        if let Some(found) = best_of(hit, &more) {
            if pick.as_ref().is_none_or(|(_, s)| found.1 > *s) {
                pick = Some(found);
            }
        }
    }
    let (track, s) = pick?;
    (s >= 3.5).then(|| LyricMatch { track, title: hit.title.clone(), artist: hit.artist.clone(), cover: hit.cover.clone(), snippet: hit.snippet.clone() })
}
