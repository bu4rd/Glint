//! The only config file: `limbo.properties`, four keys at most.
use std::{fs, path::Path};

pub struct Config {
    pub port: u16,
    pub secret: Vec<u8>,
    /// Velocity server name to send players to once `return_address` answers.
    pub return_server: Option<String>,
    pub return_address: String,
}

const TEMPLATE: &str = "\
# Velocity forwarding secret (the contents of Velocity's forwarding.secret).
# If left empty, a file called forwarding.secret next to this one is used.
secret=
port=25565

# Optional: when this Velocity server name answers a status ping, every player
# waiting here is sent back to it (e.g. your real server finished starting).
return-server=
return-address=127.0.0.1:25566
";

pub fn load(path: &str) -> Result<Config, String> {
    if !Path::new(path).exists() {
        fs::write(path, TEMPLATE).map_err(|e| format!("cannot create {path}: {e}"))?;
        eprintln!("[limbo] created {path}");
    }
    let text = fs::read_to_string(path).map_err(|e| format!("cannot read {path}: {e}"))?;
    let mut c = Config { port: 25565, secret: Vec::new(), return_server: None, return_address: "127.0.0.1:25566".into() };
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else { continue };
        let v = v.trim();
        match k.trim() {
            "port" => c.port = v.parse().map_err(|_| format!("bad port '{v}'"))?,
            "secret" => c.secret = v.as_bytes().to_vec(),
            "return-server" if !v.is_empty() => c.return_server = Some(v.to_string()),
            "return-address" if !v.is_empty() => c.return_address = v.to_string(),
            _ => {}
        }
    }
    if c.secret.is_empty() {
        let dir = Path::new(path).parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
        if let Ok(s) = fs::read_to_string(dir.join("forwarding.secret")) {
            c.secret = s.trim().as_bytes().to_vec();
        }
    }
    if c.secret.is_empty() {
        return Err(format!("no forwarding secret: put Velocity's secret in {path} (secret=...) or in forwarding.secret"));
    }
    Ok(c)
}
