use image::{ImageBuffer, Rgba};
use tempfile::TempDir;

use snapvault_lib::app::bootstrap::open_library;
use snapvault_lib::features::backup::{
    create_backup, restore_backup_to_dir, validate_backup, BackupManifest,
};
use snapvault_lib::features::duplicates::{list_duplicate_groups, list_similar_groups};
use snapvault_lib::features::imports::import_files;
use snapvault_lib::features::jobs::{cancel_job, enqueue_job, list_jobs, mark_job_state, retry_job};
use snapvault_lib::features::library::dto::ListFilter;
use snapvault_lib::features::library::repository::{
    get_counts, get_screenshot_detail, list_screenshots, move_to_trash, purge_items,
    restore_from_trash, set_favorite, update_note,
};
use snapvault_lib::features::ocr::save_text_correction;
use snapvault_lib::features::organization::classifier::{auto_categorize_all, classify_content};
use snapvault_lib::features::organization::{
    add_tag_to_screenshot, add_to_collection, create_collection, create_smart_collection,
    delete_collection, delete_smart_collection, delete_tag, list_categories, list_collections,
    list_smart_collections, list_tags, remove_tag_from_screenshot, rename_tag, set_category,
};
use snapvault_lib::features::qr::classify_payload;
use snapvault_lib::features::search::{build_safe_fts_query, rebuild_search_index};
use snapvault_lib::features::storage::{clear_thumbnail_cache, get_storage_usage};
use snapvault_lib::features::watched_folders::{
    add_watch_folder, list_watch_folders, remove_watch_folder, rescan_watch_folder,
};
use snapvault_lib::infrastructure::filesystem::LibraryPaths;
use snapvault_lib::infrastructure::imaging::{compute_dhash, hamming_distance_hex};

fn create_solid_png(path: &std::path::Path, w: u32, h: u32, r: u8, g: u8, b: u8) {
    let img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::from_pixel(w, h, Rgba([r, g, b, 255]));
    img.save(path).expect("save png");
}

fn create_gradient_png(path: &std::path::Path, w: u32, h: u32, invert: bool) {
    let mut img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(w, h);
    for y in 0..h {
        for x in 0..w {
            let v = ((x * 255) / w.max(1)) as u8;
            let c = if invert { 255 - v } else { v };
            img.put_pixel(x, y, Rgba([c, c, c, 255]));
        }
    }
    img.save(path).expect("save gradient png");
}

#[test]
fn path_policy_rejects_invalid_hashes_and_enforces_root() {
    assert!(LibraryPaths::blob_relative_path("short").is_err());
    assert!(LibraryPaths::blob_relative_path(&"z".repeat(64)).is_err());
    assert!(LibraryPaths::blob_relative_path(&"a".repeat(64)).is_ok());

    let tmp = TempDir::new().unwrap();
    let root = tmp.path().join("lib");
    let outside = tmp.path().join("outside");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::create_dir_all(&outside).unwrap();

    let paths = LibraryPaths::new(root.clone());
    assert!(paths.is_inside_root(&root));
    assert!(!paths.is_inside_root(&outside));
}

#[test]
fn fts_query_builder_sanitizes_and_caps_tokens() {
    assert_eq!(build_safe_fts_query(""), None);
    assert_eq!(build_safe_fts_query("   ***  "), None);
    assert_eq!(
        build_safe_fts_query("React useEffect"),
        Some("\"React\"* AND \"useEffect\"*".to_string())
    );
    assert_eq!(
        build_safe_fts_query("invoice\" OR 1=1"),
        Some("\"invoice\"* AND \"OR\"* AND \"11\"*".to_string())
    );
    // Caps at 12 tokens
    let many = (0..20).map(|i| format!("w{i}")).collect::<Vec<_>>().join(" ");
    let built = build_safe_fts_query(&many).unwrap();
    assert_eq!(built.matches(" AND ").count(), 11);
}

#[test]
fn perceptual_dhash_and_hamming_distance() {
    let tmp = TempDir::new().unwrap();
    let p1 = tmp.path().join("g1.png");
    let p2 = tmp.path().join("g2.png");
    let p_inv = tmp.path().join("inv.png");
    create_gradient_png(&p1, 128, 128, false);
    create_gradient_png(&p2, 64, 64, false); // resized copy
    create_gradient_png(&p_inv, 128, 128, true);

    let h1 = compute_dhash(&p1).unwrap();
    let h2 = compute_dhash(&p2).unwrap();
    let h_inv = compute_dhash(&p_inv).unwrap();

    assert_eq!(hamming_distance_hex(&h1, &h1), Some(0));
    assert!(hamming_distance_hex(&h1, &h2).unwrap() <= 4);
    assert!(hamming_distance_hex(&h1, &h_inv).unwrap() >= 32);
    assert_eq!(hamming_distance_hex("not-hex", &h1), None);
}

#[test]
fn qr_payload_classification_safety() {
    assert_eq!(classify_payload("https://example.com"), "url");
    assert_eq!(classify_payload("HTTP://example.com/a"), "url");
    assert_eq!(classify_payload("WIFI:S:Home;T:WPA;P:pass;;"), "unknown");
    assert_eq!(classify_payload("upi://pay?pa=test@upi"), "unknown");
    assert_eq!(classify_payload("otpauth://totp/Test"), "unknown");
    assert_eq!(classify_payload("Hello world"), "text");
}

#[test]
fn auto_classifier_covers_all_categories_and_respects_manual_override() {
    assert_eq!(classify_content("shot.png", "", true).0, "cat-qr");
    assert_eq!(classify_content("shot.png", "Invoice Total: ₹6500", false).0, "cat-receipts");
    assert_eq!(classify_content("shot.png", "TypeError: undefined is not", false).0, "cat-errors");
    assert_eq!(classify_content("shot.png", "git commit && cargo test", false).0, "cat-development");
    assert_eq!(classify_content("shot.png", "Google Search Console clicks", false).0, "cat-charts");
    assert_eq!(classify_content("shot.png", "Figma wireframe mockup", false).0, "cat-design");
    assert_eq!(classify_content("shot.png", "Add to cart checkout price", false).0, "cat-products");
    assert_eq!(classify_content("shot.png", "WhatsApp message reply", false).0, "cat-conversations");
    assert_eq!(classify_content("shot.png", "Maps directions 5 km away", false).0, "cat-maps");
    assert_eq!(classify_content("shot.png", "Tutorial lesson guide", false).0, "cat-learning");
    assert_eq!(classify_content("shot.png", "Agreement contract policy", false).0, "cat-documents");
    assert_eq!(classify_content("shot.png", "https://example.com", false).0, "cat-websites");
    assert_eq!(classify_content("shot.png", "plain sunset photo", false).0, "cat-uncategorized");

    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let src = tmp.path().join("src");
    std::fs::create_dir_all(&src).unwrap();
    let img = src.join("Screenshot_1.png");
    create_solid_png(&img, 32, 32, 10, 20, 30);

    let mut lib = open_library(&lib_root, true).unwrap();
    import_files(&mut lib.conn, &lib.paths, &[img.to_string_lossy().to_string()], "manual")
        .unwrap();
    let sid = list_screenshots(&lib.conn, &ListFilter::default()).unwrap().items[0].id.clone();

    save_text_correction(&lib.conn, &sid, "Invoice total: 6500").unwrap();
    let changed = auto_categorize_all(&lib.conn).unwrap();
    assert_eq!(changed, 1);
    assert_eq!(
        get_screenshot_detail(&lib.conn, &sid).unwrap().summary.category_id.as_deref(),
        Some("cat-receipts")
    );

    // Manual override must survive re-running auto_categorize_all
    set_category(&lib.conn, &sid, "cat-design").unwrap();
    let changed_again = auto_categorize_all(&lib.conn).unwrap();
    assert_eq!(changed_again, 0);
    assert_eq!(
        get_screenshot_detail(&lib.conn, &sid).unwrap().summary.category_id.as_deref(),
        Some("cat-design")
    );
}

#[test]
fn import_rejects_corrupt_empty_and_inside_library_files() {
    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let src = tmp.path().join("src");
    std::fs::create_dir_all(&src).unwrap();

    let empty = src.join("empty.png");
    let corrupt = src.join("corrupt.png");
    let valid = src.join("valid.png");
    std::fs::write(&empty, b"").unwrap();
    std::fs::write(&corrupt, b"not an image at all").unwrap();
    create_solid_png(&valid, 40, 40, 100, 150, 200);

    let mut lib = open_library(&lib_root, true).unwrap();
    let inside = lib_root.join("inside.png");
    create_solid_png(&inside, 20, 20, 50, 50, 50);

    let res = import_files(
        &mut lib.conn,
        &lib.paths,
        &[
            empty.to_string_lossy().to_string(),
            corrupt.to_string_lossy().to_string(),
            valid.to_string_lossy().to_string(),
            inside.to_string_lossy().to_string(),
        ],
        "manual",
    )
    .unwrap();

    assert_eq!(res.discovered, 4);
    assert_eq!(res.accepted, 1);
    assert_eq!(res.skipped, 1);
    assert_eq!(res.failed, 2);
}

#[test]
fn fts5_search_date_filter_and_trash_exclusion() {
    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let src = tmp.path().join("src");
    std::fs::create_dir_all(&src).unwrap();

    let a = src.join("alpha_receipt.png");
    let b = src.join("beta_code.png");
    create_solid_png(&a, 32, 32, 1, 2, 3);
    create_solid_png(&b, 32, 32, 4, 5, 6);

    let mut lib = open_library(&lib_root, true).unwrap();
    import_files(
        &mut lib.conn,
        &lib.paths,
        &[a.to_string_lossy().to_string(), b.to_string_lossy().to_string()],
        "manual",
    )
    .unwrap();

    let all = list_screenshots(&lib.conn, &ListFilter::default()).unwrap();
    assert_eq!(all.total, 2);
    let alpha_id = all.items.iter().find(|i| i.display_name.contains("alpha")).unwrap().id.clone();

    update_note(&lib.conn, &alpha_id, "reimbursement quartz").unwrap();
    add_tag_to_screenshot(&lib.conn, &alpha_id, "tax2026").unwrap();

    // FTS5 match hits note & tag
    let hit_note = list_screenshots(
        &lib.conn,
        &ListFilter {
            query: Some("quartz".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(hit_note.total, 1);
    assert_eq!(hit_note.items[0].id, alpha_id);

    // Date range filter excluding future range
    let future = list_screenshots(
        &lib.conn,
        &ListFilter {
            from_timestamp: Some(i64::MAX / 2),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(future.total, 0);

    // Trash excludes from FTS5 search, restore brings it back
    move_to_trash(&mut lib.conn, &[alpha_id.clone()]).unwrap();
    let trashed_hit = list_screenshots(
        &lib.conn,
        &ListFilter {
            query: Some("quartz".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(trashed_hit.total, 0);

    restore_from_trash(&mut lib.conn, &[alpha_id]).unwrap();
    let restored_hit = list_screenshots(
        &lib.conn,
        &ListFilter {
            query: Some("quartz".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(restored_hit.total, 1);
}

#[test]
fn organization_tags_collections_smart_collections_and_jobs() {
    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let src = tmp.path().join("src");
    std::fs::create_dir_all(&src).unwrap();
    let img = src.join("card.png");
    create_solid_png(&img, 24, 24, 200, 100, 50);

    let mut lib = open_library(&lib_root, true).unwrap();
    import_files(&mut lib.conn, &lib.paths, &[img.to_string_lossy().to_string()], "manual")
        .unwrap();
    let sid = list_screenshots(&lib.conn, &ListFilter::default()).unwrap().items[0].id.clone();

    // Categories seeded
    assert!(list_categories(&lib.conn).unwrap().len() >= 13);

    // Tags rename/remove/delete
    let tag = add_tag_to_screenshot(&lib.conn, &sid, "draft").unwrap();
    assert_eq!(list_tags(&lib.conn).unwrap().len(), 1);
    rename_tag(&lib.conn, &tag.id, "final").unwrap();
    assert_eq!(list_tags(&lib.conn).unwrap()[0].name, "final");
    remove_tag_from_screenshot(&lib.conn, &sid, &tag.id).unwrap();
    assert_eq!(list_tags(&lib.conn).unwrap()[0].count, 0);
    delete_tag(&lib.conn, &tag.id).unwrap();
    assert_eq!(list_tags(&lib.conn).unwrap().len(), 0);
    assert_eq!(get_counts(&lib.conn).unwrap().all, 1);

    // Collections & smart collections
    let col = create_collection(&lib.conn, "UI", "Mocks").unwrap();
    add_to_collection(&lib.conn, &col.id, &[sid.clone()]).unwrap();
    assert_eq!(list_collections(&lib.conn).unwrap()[0].count, 1);
    delete_collection(&lib.conn, &col.id).unwrap();
    assert_eq!(list_collections(&lib.conn).unwrap().len(), 0);
    assert_eq!(get_counts(&lib.conn).unwrap().all, 1);

    let sc = create_smart_collection(&lib.conn, "Invoices", r#"{"query":"invoice"}"#).unwrap();
    assert_eq!(list_smart_collections(&lib.conn).unwrap().len(), 1);
    delete_smart_collection(&lib.conn, &sc.id).unwrap();
    assert_eq!(list_smart_collections(&lib.conn).unwrap().len(), 0);

    // Jobs queue dedupe / state / retry / cancel
    let jid = enqueue_job(&lib.conn, Some(&sid), "recognize_text", "unique-k1", 50).unwrap();
    let _ = enqueue_job(&lib.conn, Some(&sid), "recognize_text", "unique-k1", 50).unwrap();
    let jobs = list_jobs(&lib.conn, 50).unwrap();
    assert_eq!(jobs.iter().filter(|j| j.id == jid).count(), 1);
    mark_job_state(&lib.conn, &jid, "failed", Some("OCR_FAILED")).unwrap();
    retry_job(&lib.conn, &jid).unwrap();
    assert_eq!(
        list_jobs(&lib.conn, 50).unwrap().iter().find(|j| j.id == jid).unwrap().state,
        "queued"
    );
    cancel_job(&lib.conn, &jid).unwrap();
    assert_eq!(
        list_jobs(&lib.conn, 50).unwrap().iter().find(|j| j.id == jid).unwrap().state,
        "cancelled"
    );

    // Favorite & rebuild index
    set_favorite(&lib.conn, &sid, true).unwrap();
    assert_eq!(get_counts(&lib.conn).unwrap().favorites, 1);
    assert_eq!(rebuild_search_index(&mut lib.conn).unwrap(), 1);

    // Storage usage & cache clear
    let usage = get_storage_usage(&lib.conn, &lib.paths).unwrap();
    assert!(usage.managed_blob_bytes > 0);
    let _ = clear_thumbnail_cache(&lib.paths).unwrap();
}

#[test]
fn watched_folder_rescan_skips_already_imported_files() {
    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let watch = tmp.path().join("shots");
    std::fs::create_dir_all(&watch).unwrap();
    let img = watch.join("shot1.png");
    create_solid_png(&img, 32, 32, 99, 88, 77);

    let mut lib = open_library(&lib_root, true).unwrap();
    let wf = add_watch_folder(&lib.conn, &lib.paths, &watch.to_string_lossy(), true).unwrap();
    assert_eq!(list_watch_folders(&lib.conn).unwrap().len(), 1);

    let first = rescan_watch_folder(&mut lib.conn, &lib.paths, &wf.id).unwrap();
    assert_eq!(first.accepted, 1);

    let second = rescan_watch_folder(&mut lib.conn, &lib.paths, &wf.id).unwrap();
    assert_eq!(second.accepted, 0);
    assert_eq!(second.skipped, 1);

    remove_watch_folder(&lib.conn, &wf.id).unwrap();
    assert_eq!(list_watch_folders(&lib.conn).unwrap().len(), 0);
}

#[test]
fn similar_groups_clusters_resized_copies_and_ignores_exact_only() {
    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let src = tmp.path().join("src");
    std::fs::create_dir_all(&src).unwrap();

    let g1 = src.join("g1.png");
    let g2 = src.join("g2.png");
    let inv = src.join("inv.png");
    create_gradient_png(&g1, 128, 128, false);
    create_gradient_png(&g2, 64, 64, false); // visually similar, different SHA-256
    create_gradient_png(&inv, 128, 128, true); // visually opposite

    let mut lib = open_library(&lib_root, true).unwrap();
    import_files(
        &mut lib.conn,
        &lib.paths,
        &[
            g1.to_string_lossy().to_string(),
            g2.to_string_lossy().to_string(),
            inv.to_string_lossy().to_string(),
        ],
        "manual",
    )
    .unwrap();

    assert_eq!(list_duplicate_groups(&lib.conn).unwrap().len(), 0);
    let sim = list_similar_groups(&lib.conn, &lib.paths, 8).unwrap();
    assert_eq!(sim.len(), 1);
    assert_eq!(sim[0].item_count, 2);
}

#[test]
fn backup_security_rejects_traversal_newer_schema_and_non_empty_restore() {
    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let src = tmp.path().join("src");
    let backups = tmp.path().join("backups");
    let non_empty = tmp.path().join("nonempty");
    let clean_restore = tmp.path().join("restored");
    std::fs::create_dir_all(&src).unwrap();
    std::fs::create_dir_all(&backups).unwrap();
    std::fs::create_dir_all(&non_empty).unwrap();
    std::fs::write(non_empty.join("existing.txt"), b"keep me").unwrap();

    let img = src.join("b.png");
    create_solid_png(&img, 32, 32, 12, 34, 56);

    let mut lib = open_library(&lib_root, true).unwrap();
    import_files(&mut lib.conn, &lib.paths, &[img.to_string_lossy().to_string()], "manual")
        .unwrap();

    let res = create_backup(&lib.conn, &lib.id, &lib.paths, &backups).unwrap();
    let bdir = std::path::PathBuf::from(&res.backup_path);

    // Refuse non-empty restore target
    assert!(restore_backup_to_dir(&bdir, &non_empty).is_err());
    assert!(non_empty.join("existing.txt").exists());

    // Valid restore works
    restore_backup_to_dir(&bdir, &clean_restore).unwrap();
    assert!(clean_restore.join("library.json").exists());

    // Reject path traversal in manifest
    let mut manifest: BackupManifest =
        serde_json::from_str(&std::fs::read_to_string(bdir.join("manifest.json")).unwrap())
            .unwrap();
    let orig_manifest = manifest.clone();
    manifest.entries[0].relative_path = "../escape.sqlite".to_string();
    std::fs::write(
        bdir.join("manifest.json"),
        serde_json::to_string(&manifest).unwrap(),
    )
    .unwrap();
    assert!(validate_backup(&bdir).is_err());

    // Reject newer schema version
    let mut future = orig_manifest;
    future.schema_version = 999;
    std::fs::write(bdir.join("manifest.json"), serde_json::to_string(&future).unwrap()).unwrap();
    assert!(validate_backup(&bdir).is_err());
}

#[test]
fn reference_counted_purge_protects_shared_blobs() {
    let tmp = TempDir::new().unwrap();
    let lib_root = tmp.path().join("lib");
    let src = tmp.path().join("src");
    std::fs::create_dir_all(&src).unwrap();

    let a = src.join("dup1.png");
    let b = src.join("dup2.png");
    create_solid_png(&a, 32, 32, 44, 55, 66);
    std::fs::copy(&a, &b).unwrap();

    let mut lib = open_library(&lib_root, true).unwrap();
    import_files(
        &mut lib.conn,
        &lib.paths,
        &[a.to_string_lossy().to_string(), b.to_string_lossy().to_string()],
        "manual",
    )
    .unwrap();

    let groups = list_duplicate_groups(&lib.conn).unwrap();
    assert_eq!(groups.len(), 1);
    let blob_path = lib.paths.blob_abs_path(&groups[0].blob_hash).unwrap();

    let (d1, r1) = purge_items(&mut lib.conn, &lib.paths, &[groups[0].items[0].id.clone()]).unwrap();
    assert_eq!(d1, 1);
    assert_eq!(r1, 0);
    assert!(blob_path.exists());

    let (d2, r2) = purge_items(&mut lib.conn, &lib.paths, &[groups[0].items[1].id.clone()]).unwrap();
    assert_eq!(d2, 1);
    assert!(r2 > 0);
    assert!(!blob_path.exists());
    assert!(a.exists() && b.exists());
}
