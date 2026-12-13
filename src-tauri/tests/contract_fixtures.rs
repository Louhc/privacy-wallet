use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use privacy_wallet::contract::{Command, WalletMessage};
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Corpus {
    version: String,
    accepted: Vec<CorpusEntry>,
    rejected: Vec<RejectedEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CorpusEntry {
    id: String,
    branch: String,
    message: Value,
}

#[derive(Debug, Deserialize)]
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
fn accepted_corpus_passes_schema_serde_and_exact_json_roundtrip() {
    let validator = load_schema_validator();
    let corpus = load_corpus();
    assert_eq!(corpus.version, "0.3.0");

    let mut request_commands = BTreeSet::new();
    let mut success_commands = BTreeSet::new();

    for entry in &corpus.accepted {
        assert!(
            validator.is_valid(&entry.message),
            "jsonschema should accept fixture {}",
            entry.id
        );

        let parsed: WalletMessage = serde_json::from_value(entry.message.clone())
            .unwrap_or_else(|err| panic!("serde should deserialize {}: {}", entry.id, err));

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
            (branch, other) => {
                panic!(
                    "fixture {} expected branch {}, parsed {:?}",
                    entry.id, branch, other
                );
            }
        }

        let roundtripped = serde_json::to_value(&parsed)
            .unwrap_or_else(|err| panic!("serde should serialize {}: {}", entry.id, err));
        assert_eq!(
            roundtripped, entry.message,
            "exact JSON round-trip mismatch for fixture {}",
            entry.id
        );
    }

    assert_eq!(
        request_commands.len(),
        38,
        "all 38 Request commands must be tested"
    );
    assert_eq!(
        success_commands.len(),
        38,
        "all 38 Success commands must be tested"
    );
    assert_eq!(
        request_commands,
        Command::ALL.iter().copied().collect::<BTreeSet<_>>()
    );
    assert_eq!(
        success_commands,
        Command::ALL.iter().copied().collect::<BTreeSet<_>>()
    );
}

#[test]
fn rejected_corpus_fails_schema_and_structural_cases_fail_serde() {
    let validator = load_schema_validator();
    let corpus = load_corpus();

    let mut checked_unknown = 0usize;
    let mut checked_null = 0usize;
    let mut checked_version_020 = 0usize;
    let mut checked_secret = 0usize;

    for entry in &corpus.rejected {
        assert!(
            !validator.is_valid(&entry.message),
            "jsonschema must reject fixture {} ({}/{})",
            entry.id,
            entry.branch,
            entry.category
        );

        if entry.serde_reject {
            let parsed = serde_json::from_value::<WalletMessage>(entry.message.clone());
            assert!(
                parsed.is_err(),
                "serde must reject structural fixture {} ({})",
                entry.id,
                entry.category
            );
            match entry.category.as_str() {
                "unknown_field" => checked_unknown += 1,
                "null_field" => checked_null += 1,
                "version_0_2_0" => checked_version_020 += 1,
                "secret_field" => checked_secret += 1,
                _ => {}
            }
        }
    }

    assert!(
        checked_unknown >= 5,
        "must exercise deny_unknown_fields across message branches"
    );
    assert!(
        checked_null >= 5,
        "must exercise absent-vs-null rejection across optional fields"
    );
    assert!(
        checked_version_020 >= 5,
        "must reject superseded 0.2.0 version across all 5 branches"
    );
    assert!(
        checked_secret >= 6,
        "must reject secret-bearing fields across sensitive commands and results"
    );
}
