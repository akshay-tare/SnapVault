use image::{ImageBuffer, Rgba};
use tempfile::TempDir;

use snapvault_lib::app::bootstrap::open_library;
use snapvault_lib::features::duplicates::list_duplicate_groups;
use snapvault_lib::features::imports::import_files;
use snapvault_lib::features::library::dto::ListFilter;
use snapvault_lib::features::library::repository::{
    get_counts, list_screenshots, move_to_trash, purge_items, restore_from_trash, set_favorite,
};
use snapvault_lib::features::ocr::save_text_correction;
use snapvault_lib::features::organization::{
    add_tag_to_screenshot, add_to_collection, create_collection,
};
use snapvault_lib::features::search::rebuild_search_index;
use snapvault_lib::features::storage::{clear_thumbnail_cache, get_storage_usage};
use snapvault_lib::features::watched_folders::{
    add_watch_folder, list_watch_folders, remove_watch_folder,
};

fn create_test_png(path: &std::path::Path, r: u8, g: u8, b: u8) {
    let img: ImageBuffer<Rgba<u8>, Vec<u8>> =
        ImageBuffer::from_pixel(64, 48, Rgba([r, g, b, 255]));
    img.save(path).expect("save test png");
}

#[test]
fn migrations_import_duplicates_trash_and_organization() {
    let tmp = TempDir::new().expect("tempdir");
    let lib_root = tmp.path().join("library");
    let src_dir = tmp.path().join("sources");
    std::fs::create_dir_all(&src_dir).unwrap();

    let img_a = src_dir.join("invoice_receipt.png");
    let img_b = src_dir.join("invoice_receipt_copy.png");
    let img_c = src_dir.join("code_error.png");
    create_test_png(&img_a, 20, 80, 200);
    std::fs::copy(&img_a, &img_b).unwrap();
    create_test_png(&img_c, 220, 60, 40);

    let mut lib = open_library(&lib_root, true).expect("open library");

    // Verify FTS5 virtual table is functional
    let fts_ok: i64 = lib
        .conn
        .query_row("SELECT COUNT(*) FROM screenshot_search", [], |r| r.get(0))
        .expect("fts5 table query");
    assert_eq!(fts_ok, 0);

    // Import 3 files (2 exact byte duplicates)
    let res = import_files(
        &mut lib.conn,
        &lib.paths,
        &[
            img_a.to_string_lossy().to_string(),
            img_b.to_string_lossy().to_string(),
            img_c.to_string_lossy().to_string(),
        ],
        "manual",
    )
    .expect("import files");

    assert_eq!(res.discovered, 3);
    assert_eq!(res.accepted, 2);
    assert_eq!(res.duplicates, 1);
    assert_eq!(res.failed, 0);

    // Originals must remain untouched
    assert!(img_a.exists());
    assert!(img_b.exists());
    assert!(img_c.exists());

    // Duplicate group detection
    let dup_groups = list_duplicate_groups(&lib.conn).expect("dup groups");
    assert_eq!(dup_groups.len(), 1);
    assert_eq!(dup_groups[0].item_count, 2);

    // List and favorite
    let all = list_screenshots(&lib.conn, &ListFilter::default()).expect("list");
    assert_eq!(all.total, 3);

    let first_id = all.items[0].id.clone();
    set_favorite(&lib.conn, &first_id, true).expect("favorite");
    add_tag_to_screenshot(&lib.conn, &first_id, "finance").expect("tag");
    save_text_correction(&lib.conn, &first_id, "Invoice Total 6500").expect("correction");

    let col = create_collection(&lib.conn, "Taxes 2026", "Receipt archive").expect("collection");
    add_to_collection(&lib.conn, &col.id, &[first_id.clone()]).expect("add to col");

    let counts = get_counts(&lib.conn).expect("counts");
    assert_eq!(counts.all, 3);
    assert_eq!(counts.favorites, 1);
    assert_eq!(counts.duplicates, 1);

    // Rebuild search index
    let indexed = rebuild_search_index(&mut lib.conn).expect("rebuild index");
    assert_eq!(indexed, 3);

    // Watch folder CRUD (must reject library root itself)
    assert!(add_watch_folder(&lib.conn, &lib.paths, &lib_root.to_string_lossy(), true).is_err());
    let wf = add_watch_folder(&lib.conn, &lib.paths, &src_dir.to_string_lossy(), true)
        .expect("add watch folder");
    assert_eq!(list_watch_folders(&lib.conn).unwrap().len(), 1);
    remove_watch_folder(&lib.conn, &wf.id).expect("remove watch folder");
    assert_eq!(list_watch_folders(&lib.conn).unwrap().len(), 0);

    // Storage usage & cache clear
    let usage = get_storage_usage(&lib.conn, &lib.paths).expect("storage usage");
    assert!(usage.managed_blob_bytes > 0);
    let _ = clear_thumbnail_cache(&lib.paths).expect("clear thumbs");

    // Trash & restore
    let trashed = move_to_trash(&mut lib.conn, &[first_id.clone()]).expect("trash");
    assert_eq!(trashed, 1);
    assert_eq!(get_counts(&lib.conn).unwrap().all, 2);
    assert_eq!(get_counts(&lib.conn).unwrap().trash, 1);

    let restored = restore_from_trash(&mut lib.conn, &[first_id]).expect("restore");
    assert_eq!(restored, 1);
    assert_eq!(get_counts(&lib.conn).unwrap().all, 3);
    assert_eq!(get_counts(&lib.conn).unwrap().trash, 0);

    // Reference-counted purge: deleting one duplicate must NOT delete the shared blob
    let dup_a = dup_groups[0].items[0].id.clone();
    let dup_b = dup_groups[0].items[1].id.clone();
    let shared_blob = lib.paths.blob_abs_path(&dup_groups[0].blob_hash).unwrap();

    let (del1, reclaimed1) = purge_items(&mut lib.conn, &lib.paths, &[dup_a]).expect("purge dup A");
    assert_eq!(del1, 1);
    assert_eq!(reclaimed1, 0);
    assert!(shared_blob.exists(), "shared blob must survive while dup B still references it");

    let (del2, reclaimed2) = purge_items(&mut lib.conn, &lib.paths, &[dup_b]).expect("purge dup B");
    assert_eq!(del2, 1);
    assert!(reclaimed2 > 0);
    assert!(!shared_blob.exists(), "blob should be reclaimed once last reference is purged");

    // External source files must still exist
    assert!(img_a.exists());
    assert!(img_b.exists());
}

#[test]
fn backup_verify_corrupt_reject_and_staged_restore() {
    use snapvault_lib::features::backup::{create_backup, restore_backup_to_dir, validate_backup};

    let tmp = TempDir::new().expect("tempdir");
    let lib_root = tmp.path().join("library");
    let src_dir = tmp.path().join("sources");
    let backup_parent = tmp.path().join("backups");
    let restore_root = tmp.path().join("restored");
    std::fs::create_dir_all(&src_dir).unwrap();
    std::fs::create_dir_all(&backup_parent).unwrap();

    let img = src_dir.join("sample_backup.png");
    create_test_png(&img, 10, 180, 90);

    let mut lib = open_library(&lib_root, true).expect("open library");
    import_files(
        &mut lib.conn,
        &lib.paths,
        &[img.to_string_lossy().to_string()],
        "manual",
    )
    .expect("import");

    // Must reject backup destination inside active library
    assert!(create_backup(&lib.conn, &lib.id, &lib.paths, &lib_root).is_err());

    // Create & validate backup
    let res = create_backup(&lib.conn, &lib.id, &lib.paths, &backup_parent).expect("backup");
    let backup_dir = std::path::PathBuf::from(&res.backup_path);
    let (_, validation) = validate_backup(&backup_dir).expect("validate");
    assert!(validation.valid);
    assert_eq!(validation.screenshot_count, 1);
    assert_eq!(validation.blob_count, 1);

    // Restore to fresh directory
    restore_backup_to_dir(&backup_dir, &restore_root).expect("restore");
    let restored_lib = open_library(&restore_root, false).expect("open restored");
    let restored_list = list_screenshots(&restored_lib.conn, &ListFilter::default()).unwrap();
    assert_eq!(restored_list.total, 1);
    assert_eq!(restored_list.items[0].display_name, "sample_backup.png");

    // Corrupt DB file inside backup and confirm validation rejects it
    let db_in_backup = backup_dir.join("database").join("library.sqlite");
    std::fs::write(&db_in_backup, b"corrupted").unwrap();
    assert!(validate_backup(&backup_dir).is_err());
}
