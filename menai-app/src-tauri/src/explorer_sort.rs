#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExplorerSortKey {
    Name,
    DateModified,
    DateCreated,
    Size,
    TypeText,
    Extension,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ExplorerSortSpec {
    pub key: ExplorerSortKey,
    pub ascending: bool,
}

pub fn normalize_windows_dir(raw: &str) -> String {
    let mut s = raw.trim().replace('/', "\\");
    if let Some(rest) = s.strip_prefix("\\\\?\\UNC\\") {
        s = format!("\\\\{}", rest);
    } else if let Some(rest) = s.strip_prefix("\\\\?\\") {
        s = rest.to_string();
    }
    while s.ends_with('\\') && s.len() > 3 {
        s.pop();
    }
    if s.len() == 2 && s.as_bytes()[1] == b':' {
        s.push('\\');
    }
    s.to_lowercase()
}

pub fn normalize_windows_file(raw: &str) -> String {
    let mut s = raw.trim().replace('/', "\\");
    if let Some(rest) = s.strip_prefix("\\\\?\\UNC\\") {
        s = format!("\\\\{}", rest);
    } else if let Some(rest) = s.strip_prefix("\\\\?\\") {
        s = rest.to_string();
    }
    s.to_lowercase()
}

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let h1 = bytes[i + 1];
            let h2 = bytes[i + 2];
            if let (Some(a), Some(b)) = (hex_val(h1), hex_val(h2)) {
                out.push((a << 4) | b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub fn decode_file_url(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if let Some(rest) = trimmed.strip_prefix("file:///") {
        let decoded = percent_decode_utf8(rest);
        return Some(normalize_windows_dir(&decoded));
    }
    if let Some(rest) = trimmed.strip_prefix("file://") {
        let decoded = percent_decode_utf8(rest);
        let unc = format!("\\\\{}", decoded.trim_start_matches('/'));
        return Some(normalize_windows_dir(&unc));
    }
    None
}

pub fn map_canonical_property_name(prop_name: &str) -> Option<ExplorerSortKey> {
    let normalized = prop_name.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "system.itemnamedisplay"
        | "system.itemnamedisplaywithoutextension"
        | "system.filename"
        | "system.itemname"
        | "system.itempathdisplay" => Some(ExplorerSortKey::Name),
        "system.datemodified"
        | "system.dateaccessed"
        | "system.itemdate"
        | "system.photo.datetaken"
        | "system.media.dateencoded"
        | "system.dateimported" => Some(ExplorerSortKey::DateModified),
        "system.datecreated" => Some(ExplorerSortKey::DateCreated),
        "system.size" => Some(ExplorerSortKey::Size),
        "system.itemtypetext" | "system.itemtype" | "system.kindtext" => {
            Some(ExplorerSortKey::TypeText)
        }
        "system.fileextension" => Some(ExplorerSortKey::Extension),
        _ => None,
    }
}

pub fn parse_sort_columns_str(raw: &str) -> Vec<ExplorerSortSpec> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let body = trimmed
        .strip_prefix("prop:")
        .or_else(|| trimmed.strip_prefix("PROP:"))
        .unwrap_or(trimmed);

    let mut specs = Vec::new();
    for token in body.split(';') {
        let t = token.trim();
        if t.is_empty() || t.eq_ignore_ascii_case("System.Null") {
            continue;
        }
        let (ascending, prop_name) = if let Some(rest) = t.strip_prefix('-') {
            (false, rest.trim())
        } else if let Some(rest) = t.strip_prefix('+') {
            (true, rest.trim())
        } else {
            (true, t)
        };
        if let Some(key) = map_canonical_property_name(prop_name) {
            specs.push(ExplorerSortSpec { key, ascending });
        }
    }
    specs
}

pub fn windows_parent_dir(file_path: &str) -> Option<String> {
    let norm = normalize_windows_file(file_path);
    let (parent, _) = norm.rsplit_once('\\')?;
    if parent.is_empty() {
        return None;
    }
    Some(normalize_windows_dir(parent))
}

#[cfg(windows)]
mod imp {
    use super::{
        decode_file_url, normalize_windows_dir, normalize_windows_file, parse_sort_columns_str,
        windows_parent_dir, ExplorerSortKey, ExplorerSortSpec,
    };
    use std::collections::HashMap;
    use std::path::Path;
    use windows::Win32::Foundation::{HWND, PROPERTYKEY, RPC_E_CHANGED_MODE, S_FALSE, S_OK};
    use windows::Win32::Storage::EnhancedStorage::{
        PKEY_DateCreated, PKEY_DateModified, PKEY_ItemNameDisplay,
        PKEY_ItemNameDisplayWithoutExtension, PKEY_ItemTypeText, PKEY_Size,
    };
    use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, IServiceProvider, CLSCTX_ALL,
        COINIT_APARTMENTTHREADED, IDispatch,
    };
    use windows::Win32::System::Variant::{VARIANT, VARIANT_0_0, VARIANT_0_0_0, VT_I4};
    use windows::Win32::UI::Shell::Common::{ITEMIDLIST, STRRET};
    use windows::Win32::UI::Shell::{
        Folder2, IEnumIDList, IFolderView, IFolderView2, IPersistFolder2, IShellBrowser,
        IShellFolder, IShellFolderViewDual, IShellFolderViewDual3, IShellWindows, IWebBrowser2,
        ILFree, SHFILEINFOW, SHGFI_TYPENAME, SHGFI_USEFILEATTRIBUTES, SHGetFileInfoW,
        SHGetPathFromIDListW, SHGDNF, SHGDN_FORPARSING, SHGDN_INFOLDER, SID_STopLevelBrowser,
        SORTCOLUMN, SORT_DESCENDING, SVGIO_ALLVIEW, SVGIO_FLAG_VIEWORDER, SWC_DESKTOP,
        SWFO_NEEDDISPATCH, ShellWindows, StrRetToBufW, _SVGIO,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, IsWindowVisible};
    use windows::core::{HSTRING, Interface};

    pub struct ExplorerFolderViewOrder {
        pub rank_by_name: HashMap<String, usize>,
        pub sort_specs: Vec<ExplorerSortSpec>,
    }

    struct CoInitGuard {
        should_uninit: bool,
    }

    impl CoInitGuard {
        fn new() -> Option<Self> {
            let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
            if hr == S_OK || hr == S_FALSE {
                Some(Self {
                    should_uninit: true,
                })
            } else if hr == RPC_E_CHANGED_MODE {
                Some(Self {
                    should_uninit: false,
                })
            } else {
                None
            }
        }
    }

    impl Drop for CoInitGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    struct PidlGuard(*mut ITEMIDLIST);

    impl Drop for PidlGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    ILFree(Some(self.0 as *const ITEMIDLIST));
                }
            }
        }
    }

    fn make_i4_variant(value: i32) -> VARIANT {
        let mut variant = VARIANT::default();
        variant.Anonymous.Anonymous = std::mem::ManuallyDrop::new(VARIANT_0_0 {
            vt: VT_I4,
            wReserved1: 0,
            wReserved2: 0,
            wReserved3: 0,
            Anonymous: VARIANT_0_0_0 { lVal: value },
        });
        variant
    }

    fn propkey_to_sort_key(propkey: PROPERTYKEY) -> Option<ExplorerSortKey> {
        if propkey == PKEY_DateModified {
            Some(ExplorerSortKey::DateModified)
        } else if propkey == PKEY_DateCreated {
            Some(ExplorerSortKey::DateCreated)
        } else if propkey == PKEY_Size {
            Some(ExplorerSortKey::Size)
        } else if propkey == PKEY_ItemTypeText {
            Some(ExplorerSortKey::TypeText)
        } else if propkey == PKEY_ItemNameDisplay
            || propkey == PKEY_ItemNameDisplayWithoutExtension
        {
            Some(ExplorerSortKey::Name)
        } else {
            None
        }
    }

    fn pidl_to_path(pidl: *const ITEMIDLIST) -> Option<String> {
        if pidl.is_null() {
            return None;
        }
        let mut buf = [0u16; 260];
        let ok = unsafe { SHGetPathFromIDListW(pidl, &mut buf) };
        if !ok.as_bool() {
            return None;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        if len == 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..len]))
    }

    fn item_pidl_to_filename(sf: &IShellFolder, pidl: *const ITEMIDLIST) -> Option<String> {
        if pidl.is_null() {
            return None;
        }
        let mut strret = STRRET::default();
        unsafe {
            sf.GetDisplayNameOf(
                pidl,
                SHGDNF(SHGDN_INFOLDER.0 | SHGDN_FORPARSING.0),
                &mut strret,
            )
            .ok()?;
        }
        let mut buf = [0u16; 520];
        unsafe {
            StrRetToBufW(&mut strret, Some(pidl), &mut buf).ok()?;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        if len == 0 {
            return None;
        }
        let raw_name = String::from_utf16_lossy(&buf[..len]);
        let file_name = Path::new(&raw_name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&raw_name)
            .trim()
            .to_string();
        if file_name.is_empty() {
            None
        } else {
            Some(file_name.to_lowercase())
        }
    }

    fn read_ifolder_view_items(fv: &IFolderView) -> HashMap<String, usize> {
        let mut rank_by_name = HashMap::new();
        let Ok(sf) = (unsafe { fv.GetFolder::<IShellFolder>() }) else {
            return rank_by_name;
        };

        let view_order_flags = _SVGIO(SVGIO_ALLVIEW.0 | SVGIO_FLAG_VIEWORDER.0);
        if let Ok(enum_ids) = unsafe { fv.Items::<IEnumIDList>(view_order_flags) } {
            let mut batch: [*mut ITEMIDLIST; 64] = [std::ptr::null_mut(); 64];
            let mut rank = 0usize;
            loop {
                let mut fetched: u32 = 0;
                let hr = unsafe { enum_ids.Next(&mut batch, Some(&mut fetched)) };
                if hr.is_err() || fetched == 0 {
                    break;
                }
                for ptr in batch.iter().take(fetched as usize) {
                    let _guard = PidlGuard(*ptr);
                    if let Some(name_lower) = item_pidl_to_filename(&sf, *ptr as *const ITEMIDLIST)
                    {
                        rank_by_name.entry(name_lower).or_insert_with(|| {
                            let current = rank;
                            rank += 1;
                            current
                        });
                    }
                }
                batch.fill(std::ptr::null_mut());
                if hr == S_FALSE {
                    break;
                }
            }
        }

        if rank_by_name.is_empty() {
            if let Ok(count) = unsafe { fv.ItemCount(SVGIO_ALLVIEW) } {
                let mut rank = 0usize;
                for i in 0..count {
                    if let Ok(pidl) = unsafe { fv.Item(i) } {
                        let _guard = PidlGuard(pidl);
                        if let Some(name_lower) =
                            item_pidl_to_filename(&sf, pidl as *const ITEMIDLIST)
                        {
                            rank_by_name.entry(name_lower).or_insert_with(|| {
                                let current = rank;
                                rank += 1;
                                current
                            });
                        }
                    }
                }
            }
        }

        rank_by_name
    }

    fn read_ifolder_view_sort_specs(fv: &IFolderView) -> Vec<ExplorerSortSpec> {
        let Ok(fv2) = fv.cast::<IFolderView2>() else {
            return Vec::new();
        };
        let Ok(count) = (unsafe { fv2.GetSortColumnCount() }) else {
            return Vec::new();
        };
        if count <= 0 {
            return Vec::new();
        }
        let capped = (count as usize).min(8);
        let mut cols = vec![SORTCOLUMN::default(); capped];
        if unsafe { fv2.GetSortColumns(&mut cols) }.is_err() {
            return Vec::new();
        }
        cols.into_iter()
            .filter_map(|c| {
                propkey_to_sort_key(c.propkey).map(|key| ExplorerSortSpec {
                    key,
                    ascending: c.direction != SORT_DESCENDING,
                })
            })
            .collect()
    }

    struct CandidateMatch {
        score: i32,
        order: ExplorerFolderViewOrder,
    }

    fn extract_sort_specs_from_dual3(sfv: &IShellFolderViewDual) -> Vec<ExplorerSortSpec> {
        let Ok(sfv3) = sfv.cast::<IShellFolderViewDual3>() else {
            return Vec::new();
        };

        let mut specs = Vec::new();
        if let Ok(group_bstr) = unsafe { sfv3.GroupBy() } {
            let group_str = group_bstr.to_string();
            for spec in parse_sort_columns_str(&group_str) {
                specs.push(spec);
            }
        }

        if let Ok(sort_bstr) = unsafe { sfv3.SortColumns() } {
            let sort_str = sort_bstr.to_string();
            for spec in parse_sort_columns_str(&sort_str) {
                if !specs.contains(&spec) {
                    specs.push(spec);
                }
            }
        }

        specs
    }

    fn try_match_via_web_browser(
        dispatch: &IDispatch,
        target_dirs: &[String],
        target_file: Option<&str>,
        fg_hwnd: HWND,
        is_desktop: bool,
    ) -> Option<CandidateMatch> {
        let wb: IWebBrowser2 = dispatch.cast().ok()?;
        let doc = unsafe { wb.Document().ok()? };
        let sfv: IShellFolderViewDual = doc.cast().ok()?;

        let mut folder_paths = Vec::new();
        if let Ok(url_bstr) = unsafe { wb.LocationURL() } {
            if let Some(decoded) = decode_file_url(&url_bstr.to_string()) {
                folder_paths.push(decoded);
            }
        }

        if let Ok(folder) = unsafe { sfv.Folder() } {
            if let Ok(folder2) = folder.cast::<Folder2>() {
                if let Ok(self_item) = unsafe { folder2.Self_() } {
                    if let Ok(path_bstr) = unsafe { self_item.Path() } {
                        let norm = normalize_windows_dir(&path_bstr.to_string());
                        if !norm.is_empty() && !folder_paths.contains(&norm) {
                            folder_paths.push(norm);
                        }
                    }
                }
            }
        }

        let focused_file = unsafe { sfv.FocusedItem().ok() }
            .and_then(|item| unsafe { item.Path().ok() })
            .map(|b| normalize_windows_file(&b.to_string()))
            .filter(|s| !s.is_empty());

        let mut matched_selected_file = false;
        if let Some(target_f) = target_file {
            if focused_file.as_deref() != Some(target_f) {
                if let Ok(selected) = unsafe { sfv.SelectedItems() } {
                    if let Ok(count) = unsafe { selected.Count() } {
                        for idx in 0..count.min(32) {
                            let var = make_i4_variant(idx);
                            if let Ok(item) = unsafe { selected.Item(&var) } {
                                if let Ok(path_bstr) = unsafe { item.Path() } {
                                    if normalize_windows_file(&path_bstr.to_string()) == target_f {
                                        matched_selected_file = true;
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let exact_focused_file = target_file.is_some() && focused_file.as_deref() == target_file;
        let folder_matched = folder_paths
            .iter()
            .any(|fp| target_dirs.iter().any(|td| td == fp));
        let focused_parent_matched = focused_file
            .as_deref()
            .and_then(windows_parent_dir)
            .map_or(false, |parent| target_dirs.iter().any(|td| *td == parent));

        if !exact_focused_file
            && !matched_selected_file
            && !folder_matched
            && !focused_parent_matched
        {
            return None;
        }

        let sort_specs = extract_sort_specs_from_dual3(&sfv);
        if sort_specs.is_empty() {
            return None;
        }

        let mut score: i32 = if is_desktop { 10 } else { 30 };
        if exact_focused_file {
            score += 1000;
        } else if matched_selected_file {
            score += 800;
        }
        if folder_matched {
            score += 200;
        } else if focused_parent_matched {
            score += 150;
        }

        if let Ok(sh_hwnd) = unsafe { wb.HWND() } {
            let hwnd = HWND(sh_hwnd.0 as *mut core::ffi::c_void);
            if hwnd != HWND::default() {
                if hwnd == fg_hwnd {
                    score += 100;
                }
                if unsafe { IsWindowVisible(hwnd).as_bool() } {
                    score += 30;
                }
            }
        }

        // Bonus tie-breaker for Windows 11 active tab visibility if IServiceProvider happens to work
        if let Ok(sp) = dispatch.cast::<IServiceProvider>() {
            if let Ok(sb) = unsafe { sp.QueryService::<IShellBrowser>(&SID_STopLevelBrowser) } {
                if let Ok(sv) = unsafe { sb.QueryActiveShellView() } {
                    if let Ok(sv_hwnd) = unsafe { sv.GetWindow() } {
                        if sv_hwnd != HWND::default()
                            && unsafe { IsWindowVisible(sv_hwnd).as_bool() }
                        {
                            score += 80;
                        }
                    }
                }
            }
        }

        Some(CandidateMatch {
            score,
            order: ExplorerFolderViewOrder {
                rank_by_name: HashMap::new(),
                sort_specs,
            },
        })
    }

    fn try_match_via_shell_browser(
        dispatch: &IDispatch,
        target_dirs: &[String],
        fg_hwnd: HWND,
        is_desktop: bool,
    ) -> Option<CandidateMatch> {
        let sp: IServiceProvider = dispatch.cast().ok()?;
        let sb: IShellBrowser = unsafe { sp.QueryService(&SID_STopLevelBrowser).ok()? };
        let sb_hwnd = unsafe { sb.GetWindow().unwrap_or(HWND::default()) };
        let sv = unsafe { sb.QueryActiveShellView().ok()? };
        let sv_hwnd = unsafe { sv.GetWindow().unwrap_or(HWND::default()) };
        let fv: IFolderView = sv.cast().ok()?;

        let pf2: IPersistFolder2 = unsafe { fv.GetFolder().ok()? };
        let cur_pidl = unsafe { pf2.GetCurFolder().ok()? };
        let _pidl_guard = PidlGuard(cur_pidl);

        let folder_path = pidl_to_path(cur_pidl as *const ITEMIDLIST)?;
        let normalized_folder = normalize_windows_dir(&folder_path);

        if !target_dirs.iter().any(|t| *t == normalized_folder) {
            return None;
        }

        let rank_by_name = read_ifolder_view_items(&fv);
        let sort_specs = read_ifolder_view_sort_specs(&fv);
        if rank_by_name.is_empty() && sort_specs.is_empty() {
            return None;
        }

        let mut score: i32 = if is_desktop { 5 } else { 20 };
        if sb_hwnd != HWND::default() {
            if sb_hwnd == fg_hwnd {
                score += 100;
            }
            if unsafe { IsWindowVisible(sb_hwnd).as_bool() } {
                score += 20;
            }
        }
        if sv_hwnd != HWND::default() && unsafe { IsWindowVisible(sv_hwnd).as_bool() } {
            score += 50;
        }

        Some(CandidateMatch {
            score,
            order: ExplorerFolderViewOrder {
                rank_by_name,
                sort_specs,
            },
        })
    }

    fn query_on_sta_thread(
        dir_path: &str,
        active_file_path: Option<&str>,
    ) -> Option<ExplorerFolderViewOrder> {
        let _co_guard = CoInitGuard::new()?;

        let mut target_dirs = vec![normalize_windows_dir(dir_path)];
        if let Ok(canon) = std::fs::canonicalize(dir_path) {
            let norm_canon = normalize_windows_dir(&canon.to_string_lossy());
            if !target_dirs.contains(&norm_canon) {
                target_dirs.push(norm_canon);
            }
        }

        let target_file_owned = active_file_path.map(normalize_windows_file);
        let target_file = target_file_owned.as_deref();

        let shell_windows: IShellWindows =
            unsafe { CoCreateInstance(&ShellWindows, None, CLSCTX_ALL).ok()? };
        let fg_hwnd = unsafe { GetForegroundWindow() };

        let mut best: Option<CandidateMatch> = None;

        let mut consider = |dispatch: &IDispatch, is_desktop: bool| {
            let candidate = try_match_via_web_browser(
                dispatch,
                &target_dirs,
                target_file,
                fg_hwnd,
                is_desktop,
            )
            .or_else(|| {
                try_match_via_shell_browser(dispatch, &target_dirs, fg_hwnd, is_desktop)
            });
            if let Some(cand) = candidate {
                let replace = best
                    .as_ref()
                    .map_or(true, |prev| cand.score > prev.score);
                if replace {
                    best = Some(cand);
                }
            }
        };

        if let Ok(count) = unsafe { shell_windows.Count() } {
            for idx in 0..count {
                let var = make_i4_variant(idx);
                if let Ok(dispatch) = unsafe { shell_windows.Item(&var) } {
                    consider(&dispatch, false);
                }
            }
        }

        let mut desktop_hwnd: i32 = 0;
        let empty = VARIANT::default();
        if let Ok(desktop_dispatch) = unsafe {
            shell_windows.FindWindowSW(
                &empty,
                &empty,
                SWC_DESKTOP,
                &mut desktop_hwnd,
                SWFO_NEEDDISPATCH,
            )
        } {
            consider(&desktop_dispatch, true);
        }

        best.map(|m| m.order)
    }

    pub fn query_explorer_folder_order(
        dir_path: &str,
        active_file_path: Option<&str>,
    ) -> Option<ExplorerFolderViewOrder> {
        let dir_owned = dir_path.to_string();
        let file_owned = active_file_path.map(|s| s.to_string());
        let (tx, rx) = std::sync::mpsc::channel::<Option<ExplorerFolderViewOrder>>();
        let spawned = std::thread::Builder::new()
            .name("menai-explorer-sort".to_string())
            .spawn(move || {
                let order = query_on_sta_thread(&dir_owned, file_owned.as_deref());
                let _ = tx.send(order);
            });
        if spawned.is_err() {
            return None;
        }
        rx.recv_timeout(std::time::Duration::from_millis(600))
            .ok()
            .flatten()
    }

    pub fn get_shell_type_name(ext: &str) -> String {
        let sample_name = if ext.is_empty() {
            "file".to_string()
        } else {
            format!("file.{}", ext)
        };
        let wide = HSTRING::from(sample_name);
        let mut shfi = SHFILEINFOW::default();
        let ok = unsafe {
            SHGetFileInfoW(
                &wide,
                FILE_ATTRIBUTE_NORMAL,
                Some(&mut shfi),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_TYPENAME | SHGFI_USEFILEATTRIBUTES,
            )
        };
        if ok != 0 {
            let len = shfi
                .szTypeName
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(shfi.szTypeName.len());
            if len > 0 {
                return String::from_utf16_lossy(&shfi.szTypeName[..len]);
            }
        }
        ext.to_lowercase()
    }
}

#[cfg(windows)]
pub use imp::{get_shell_type_name, query_explorer_folder_order, ExplorerFolderViewOrder};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sort_columns_with_signs_and_prop_prefix() {
        assert_eq!(
            parse_sort_columns_str("prop:-System.DateModified;+System.ItemNameDisplay;"),
            vec![
                ExplorerSortSpec {
                    key: ExplorerSortKey::DateModified,
                    ascending: false,
                },
                ExplorerSortSpec {
                    key: ExplorerSortKey::Name,
                    ascending: true,
                },
            ]
        );
        assert_eq!(
            parse_sort_columns_str("prop:+System.Size;-System.ItemTypeText;"),
            vec![
                ExplorerSortSpec {
                    key: ExplorerSortKey::Size,
                    ascending: true,
                },
                ExplorerSortSpec {
                    key: ExplorerSortKey::TypeText,
                    ascending: false,
                },
            ]
        );
        assert_eq!(
            parse_sort_columns_str("prop:-System.DateCreated;"),
            vec![ExplorerSortSpec {
                key: ExplorerSortKey::DateCreated,
                ascending: false,
            }]
        );
    }

    #[test]
    fn decodes_file_urls_including_korean_utf8_percent_encoding() {
        assert_eq!(
            decode_file_url("file:///D:/My%20Photos/%EC%82%AC%EC%A7%84/"),
            Some("d:\\my photos\\사진".to_string())
        );
        assert_eq!(
            decode_file_url("file:///C:/"),
            Some("c:\\".to_string())
        );
        assert_eq!(
            decode_file_url("file://nas-server/media/clips"),
            Some("\\\\nas-server\\media\\clips".to_string())
        );
    }

    #[test]
    fn normalizes_windows_paths_consistently() {
        assert_eq!(
            normalize_windows_dir("\\\\?\\C:\\Users\\Test\\Pictures\\"),
            "c:\\users\\test\\pictures"
        );
        assert_eq!(normalize_windows_dir("D:"), "d:\\");
        assert_eq!(
            windows_parent_dir("D:\\Photos\\shot_01.jpg"),
            Some("d:\\photos".to_string())
        );
    }
}
