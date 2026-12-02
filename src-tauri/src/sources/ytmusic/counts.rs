//! Play counts ("1.6B plays") and monthly listeners ("12.3M monthly audience").

use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

static PLAY_COUNT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(\d[\d,]*(?:\.\d+)?)\s*(k|m|b|thousand|million|billion)?\s+(?:plays?|views?)$").unwrap());

fn multiplier(unit: &str) -> f64 {
    match unit {
        "k" | "thousand" | "thousands" | "тыс" => 1e3,
        "m" | "million" | "millions" | "mln" | "млн" => 1e6,
        "b" | "billion" | "billions" | "bln" | "млрд" => 1e9,
        _ => 1.0,
    }
}

/// "1.6B plays" → 1 600 000 000; `None` for any other text.
pub fn parse_play_count(text: &str) -> Option<u64> {
    let caps = PLAY_COUNT.captures(text.trim())?;
    let value: f64 = caps[1].replace(',', "").parse().ok()?;
    let unit = caps.get(2).map(|m| m.as_str().to_lowercase()).unwrap_or_default();
    Some((value * multiplier(&unit)).round() as u64)
}

pub fn is_play_count(text: &str) -> bool {
    parse_play_count(text).is_some()
}

/// The first play or view count among a row's runs.
pub fn plays_of(runs: &[&Value]) -> Option<u64> {
    runs.iter().find_map(|r| r["text"].as_str().and_then(parse_play_count))
}

static ATTACHED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\d[\d.,]*)([KMBkmb])\b").unwrap());
static WORDED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)([\d.,\s\u{a0}\u{202f}]+)\s+(millions?|billions?|thousands?|млрд|млн|тыс|mln|bln)(?:\s|$|[.,])").unwrap());
static PLAIN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"([\d.,\s\u{a0}\u{202f}]+)").unwrap());
static GROUPED_COMMA: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{1,3}(,\d{3})+(\.\d+)?$").unwrap());
static GROUPED_DOT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{1,3}(\.\d{3})+$").unwrap());

fn parse_amount(raw: &str) -> Option<f64> {
    let compact: String = raw.chars().filter(|c| !c.is_whitespace() && *c != '\u{a0}' && *c != '\u{202f}').collect();
    let (dot, comma) = (compact.contains('.'), compact.contains(','));
    if dot && comma {
        let decimal_is_dot = compact.rfind('.') > compact.rfind(',');
        let (thousands, decimal) = if decimal_is_dot { (',', '.') } else { ('.', ',') };
        return compact.replace(thousands, "").replace(decimal, ".").parse().ok();
    }
    if comma {
        return if GROUPED_COMMA.is_match(&compact) { compact.replace(',', "").parse().ok() } else { compact.replace(',', ".").parse().ok() };
    }
    if dot && GROUPED_DOT.is_match(&compact) {
        return compact.replace('.', "").parse().ok();
    }
    compact.parse().ok()
}

/// "12.3M monthly audience" → 12 300 000.
pub fn parse_listeners(value: &str) -> Option<u64> {
    let caps = ATTACHED.captures(value).or_else(|| WORDED.captures(value)).or_else(|| PLAIN.captures(value))?;
    let number = caps.get(1)?.as_str().trim();
    if !number.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    let suffix = caps.get(2).map(|m| m.as_str().trim().to_lowercase()).unwrap_or_default();
    let amount = parse_amount(number)?;
    amount.is_finite().then(|| (amount * multiplier(&suffix)).round() as u64)
}

/// Artists past 50k monthly listeners get the verified badge.
pub fn is_verified(monthly_listeners: Option<&str>) -> bool {
    monthly_listeners.and_then(parse_listeners).is_some_and(|n| n >= 50_000)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn play_counts() {
        assert_eq!(parse_play_count("1.6B plays"), Some(1_600_000_000));
        assert_eq!(parse_play_count("884M views"), Some(884_000_000));
        assert_eq!(parse_play_count("1,234 plays"), Some(1234));
        assert_eq!(parse_play_count("1 play"), Some(1));
        assert_eq!(parse_play_count("Beach Bunny"), None);
    }

    #[test]
    fn listeners() {
        assert_eq!(parse_listeners("12.3M monthly audience"), Some(12_300_000));
        assert_eq!(parse_listeners("1,234,567 monthly listeners"), Some(1_234_567));
        assert!(is_verified(Some("2.1M monthly audience")));
        assert!(!is_verified(Some("900 monthly audience")));
    }
}
