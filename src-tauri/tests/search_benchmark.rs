use std::time::Instant;

use rusqlite::params;
use tempfile::TempDir;

use snapvault_lib::app::bootstrap::open_library;
use snapvault_lib::features::search::build_safe_fts_query;

#[test]
#[ignore] // Run manually with: cargo test --release --test search_benchmark -- --ignored --nocapture
fn bench_fts5_search_100k_records() {
    let tmp = TempDir::new().expect("tempdir");
    let lib_root = tmp.path().join("bench-lib");
    let mut lib = open_library(&lib_root, true).expect("open library");

    let start_insert = Instant::now();
    let tx = lib.conn.transaction().expect("tx");
    let hash = "a".repeat(64);
    tx.execute(
        "INSERT INTO blobs (hash, relative_path, size_bytes, state, created_at)
         VALUES (?1, 'aa/aa/dummy', 1024, 'ready', 1)",
        params![hash],
    )
    .unwrap();

    for i in 0..100_000i64 {
        let id = format!("s-{i}");
        let filename = if i % 500 == 0 {
            format!("invoice_receipt_{i}.png")
        } else {
            format!("screenshot_{i}.png")
        };
        let ocr = if i % 1000 == 0 {
            "React useEffect error invoice total 6500 GitHub"
        } else {
            "sample console log output dashboard metrics settings"
        };
        tx.execute(
            "INSERT INTO screenshots (id, blob_hash, filename, format, width, height, imported_at, favorite, note, updated_at, revision)
             VALUES (?1, ?2, ?3, 'png', 1920, 1080, ?4, 0, '', ?4, 1)",
            params![id, hash, filename, i],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO screenshot_search (screenshot_id, filename, folder_label, tags_text, category_text, note_text, raw_ocr_text, corrected_text)
             VALUES (?1, ?2, '', 'dev', 'code', '', ?3, '')",
            params![id, filename, ocr],
        )
        .unwrap();
    }
    tx.commit().expect("commit 100k");
    println!("Inserted 100,000 records in {:?}", start_insert.elapsed());

    let query = build_safe_fts_query("invoice 6500").expect("query");
    let mut timings = Vec::with_capacity(20);
    let mut last_count = 0i64;
    for _ in 0..20 {
        let t0 = Instant::now();
        last_count = lib
            .conn
            .query_row(
                "SELECT COUNT(*) FROM screenshot_search WHERE screenshot_search MATCH ?1",
                params![query],
                |r| r.get(0),
            )
            .expect("fts query");
        timings.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    timings.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let p95 = timings[(timings.len() * 95) / 100 - 1];
    println!("100k FTS5 query '{query}': {last_count} hits | P95 = {p95:.2} ms");
    assert!(p95 < 200.0, "P95 search latency {p95:.2} ms exceeded 200 ms budget");
}
