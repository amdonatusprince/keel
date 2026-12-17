//! keel-engine check|risk <input.json>   (exit 2 = rejected; stdout has the reason)
use std::{env, fs, process::exit};

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let (Some(cmd), Some(path)) = (args.first(), args.get(1)) else {
        eprintln!("usage: keel-engine <check|risk> <input.json>");
        exit(1);
    };
    let raw = fs::read_to_string(path).unwrap_or_else(|e| { eprintln!("reading {path}: {e}"); exit(1) });
    let input = keel_engine::parse(&raw).unwrap_or_else(|e| { eprintln!("parsing {path}: {e}"); exit(1) });
    let (out, ok) = match cmd.as_str() {
        "check" => keel_engine::check(&input),
        "risk" => keel_engine::risk(&input),
        _ => { eprintln!("usage: keel-engine <check|risk> <input.json>"); exit(1) }
    };
    println!("{out}");
    if !ok { exit(2) }
}
