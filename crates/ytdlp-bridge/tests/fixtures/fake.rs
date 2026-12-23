// Compiled with rustc by the integration harness, never shipped as a binary.
use std::{env, fs, process::Command, thread::sleep, time::Duration};

fn main() {
    let args: Vec<_> = env::args().skip(1).collect();
    if args[0] == "child" {
        sleep(Duration::from_secs(30));
        return;
    }
    if args.iter().any(|s| s == "--version") {
        println!("2026.03.17");
        return;
    }
    let case = args.last().unwrap().rsplit('/').next().unwrap();
    assert_eq!(args[args.len() - 2], "--");
    if args.iter().any(|a| a == "-J") {
        match case {
            "bad" => println!("not JSON"),
            "list" => println!(r#"{{"_type":"playlist","entries":[]}}"#),
            "multi" => println!(r#"{{"_type":"multi_video"}}"#),
            "long" => eprintln!("{}", "x".repeat(100_000)),
            "delay" => sleep(Duration::from_secs(30)),
            _ => println!(
                r#"{{"id":"track","title":"Песня \"№1\"","artist":"Артист","album":null,"formats":[{{"format_id":"op","abr":null}}],"extra":true}}"#
            ),
        }
        return;
    }
    assert!(args.iter().any(|a| a == "bestaudio"));
    if case == "hang" {
        let mut child = Command::new(env::current_exe().unwrap())
            .arg("child")
            .spawn()
            .unwrap();
        fs::write("started", b"1").unwrap();
        child.wait().unwrap();
    }
    if case == "spam" {
        for _ in 0..4000 {
            eprintln!("log: {}", "x".repeat(128));
        }
    }
    if case == "progress" {
        eprintln!(r#"PROGRESS:{{"downloaded_bytes":512,"total_bytes":null}}"#);
        sleep(Duration::from_millis(300));
    }
    if case == "missing" {
        return;
    }
    let file = "media.opus";
    if case == "outside" {
        println!(r#"FILE:{{"id":"track","filepath":"../media.opus"}}"#);
        return;
    }
    #[cfg(unix)]
    if case == "symlink" {
        std::os::unix::fs::symlink("../media.opus", file).unwrap();
        println!(r#"FILE:{{"id":"track","filepath":"media.opus"}}"#);
        return;
    }
    fs::write(file, if case == "empty" { "" } else { "data" }).unwrap();
    let line = r#"FILE:{"id":"track","filepath":"media.opus"}"#;
    eprintln!("{line}");
    if case == "twice" {
        println!("{line}");
    }
    if case == "fail" {
        eprintln!("HTTP Error 403 https://example.org/?secret=do-not-log");
        std::process::exit(9);
    }
}
