use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use privacy_wallet::contract::{Command, WalletMessage};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Corpus {
    version: String,
    accepted: Vec<CorpusEntry>,
    rejected: Vec<RejectedEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CorpusEntry {
    id: String,
    branch: String,
    message: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RejectedEntry {
    id: String,
    branch: String,
    category: String,
    serde_reject: bool,
    message: Value,
}

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("src-tauri parent")
        .to_path_buf()
}

fn load_schema_validator() -> jsonschema::Validator {
    let schema_path =
        repo_root().join("specs/001-privacy-wallet-frontend/contracts/ipc-schema.json");
    let raw = fs::read_to_string(&schema_path).expect("read ipc-schema.json");
    let schema: Value = serde_json::from_str(&raw).expect("parse ipc-schema.json");
    jsonschema::draft7::options()
        .should_validate_formats(true)
        .build(&schema)
        .expect("compile draft-07 schema")
}

fn load_corpus() -> Corpus {
    let corpus_path = repo_root().join("tests/contract/fixtures/messages.json");
    let raw = fs::read_to_string(&corpus_path).expect("read messages.json");
    serde_json::from_str(&raw).expect("parse messages.json")
}

#[test]
fn corpus_covers_superseded_versions_and_structural_rejections() {
    let corpus = load_corpus();
    assert_eq!(corpus.version, "0.4.0");
    let branches = BTreeSet::from(["Request", "Success", "Failure", "Channel", "Refresh"]);
    for version in ["0.1.0", "0.2.0", "0.3.0"] {
        let covered: BTreeSet<_> = corpus
            .rejected
            .iter()
            .filter(|entry| entry.serde_reject && entry.message["version"] == version)
            .map(|entry| entry.branch.as_str())
            .collect();
        assert_eq!(covered, branches, "missing rejection for {version}");
    }

    for entry in &corpus.rejected {
        if !entry.category.starts_with("version_") {
            assert!(
                entry.message["version"] == corpus.version,
                "stale fixture {}",
                entry.id
            );
        }
        if matches!(
            entry.category.as_str(),
            "unknown_field" | "missing_field" | "null_field" | "secret_field" | "tag"
        ) {
            assert!(entry.serde_reject, "expected structural case {}", entry.id);
        }
    }
}

#[test]
fn roundtrip_corpus_exercises_sample_fields_and_omissions() {
    let corpus = load_corpus();
    let messages = |command: &'static str| {
        corpus
            .accepted
            .iter()
            .filter(move |entry| entry.message["command"] == command)
            .map(|entry| &entry.message)
    };
    assert!(messages("create_wallet").any(|m| m["args"]["setup"]["kind"] == "sampleNamed"));
    assert!(messages("estimate_operation").any(|m| m["args"]["intent"]["method"] == "direct"));
    assert!(messages("get_capabilities").any(|m| m["result"]["resetSample"] == true));
    assert!(messages("reset_sample_session")
        .any(|m| m["idempotencyKey"].is_string() && m["args"] == serde_json::json!({})));
    assert!(messages("reset_sample_session").any(|m| m["result"]["reset"] == true));

    for (command, kind, path) in [
        ("list_wallets", None, "/result/items/0/label"),
        ("get_wallet", Some("locked"), "/result/label"),
        ("get_wallet", Some("unlocked"), "/result/label"),
        ("get_transaction", None, "/result/counterparty"),
    ] {
        let matches_result =
            |m: &Value| m["kind"] == "success" && kind.is_none_or(|k| m["result"]["kind"] == k);
        let mut results = messages(command).filter(|m| matches_result(m));
        assert!(
            results
                .clone()
                .any(|m| m.pointer(path).is_some_and(|value| !value.is_null())),
            "missing {command} field {path}"
        );
        assert!(
            results.any(|m| m.pointer(path).is_none()),
            "missing {command} omission {path}"
        );
        assert!(
            corpus.rejected.iter().any(|entry| {
                entry.serde_reject
                    && entry.message["command"] == command
                    && matches_result(&entry.message)
                    && entry.message.pointer(path) == Some(&Value::Null)
            }),
            "missing {command} null rejection {path}"
        );
    }
}

#[test]
fn accepted_corpus_passes_schema() {
    let validator = load_schema_validator();
    let corpus = load_corpus();
    for entry in &corpus.accepted {
        assert!(
            validator.is_valid(&entry.message),
            "jsonschema should accept fixture {}",
            entry.id
        );
    }
}

#[test]
fn accepted_corpus_roundtrips_exactly_through_serde() {
    let corpus = load_corpus();
    let mut request_commands = BTreeSet::new();
    let mut success_commands = BTreeSet::new();

    for entry in &corpus.accepted {
        let parsed: WalletMessage = serde_json::from_value(entry.message.clone())
            .unwrap_or_else(|_| panic!("serde should deserialize {}", entry.id));

        match (&entry.branch[..], &parsed) {
            ("Request", WalletMessage::Request(req)) => {
                request_commands.insert(req.command());
            }
            ("Success", WalletMessage::Success(res)) => {
                success_commands.insert(res.command());
            }
            ("Failure", WalletMessage::Failure(_))
            | ("Channel", WalletMessage::Channel(_))
            | ("Refresh", WalletMessage::Refresh(_)) => {}
            (branch, _) => panic!("fixture {} expected branch {}", entry.id, branch),
        }

        let roundtripped = serde_json::to_value(&parsed)
            .unwrap_or_else(|_| panic!("serde should serialize {}", entry.id));
        // Keep both JSON values out of assertion output, including on a failed round trip.
        assert!(
            roundtripped == entry.message,
            "exact JSON round-trip mismatch for fixture {}",
            entry.id
        );
    }

    let commands = BTreeSet::from(Command::ALL);
    assert_eq!(Command::ALL.len(), 39);
    assert_eq!(commands.len(), 39);
    assert_eq!(request_commands, commands);
    assert_eq!(success_commands, commands);
}

#[test]
fn rejected_corpus_fails_schema() {
    let validator = load_schema_validator();
    let corpus = load_corpus();

    for entry in &corpus.rejected {
        assert!(
            !validator.is_valid(&entry.message),
            "jsonschema must reject fixture {} ({}/{})",
            entry.id,
            entry.branch,
            entry.category
        );
    }
}

#[test]
fn structural_rejections_fail_serde_independently_of_schema() {
    let corpus = load_corpus();
    for entry in corpus.rejected.into_iter().filter(|e| e.serde_reject) {
        assert!(
            serde_json::from_value::<WalletMessage>(entry.message).is_err(),
            "serde must reject structural fixture {} ({})",
            entry.id,
            entry.category
        );
    }
}
