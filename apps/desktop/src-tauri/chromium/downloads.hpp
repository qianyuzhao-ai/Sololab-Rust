// Included by runtime.hpp, on CEF's UI thread. Only retain control callbacks,
// never CefDownloadItem itself. The save location comes from the system dialog.
NSString *asString(const cef_string_t *value) {
    if (!value || !value->length) return @"";
    return [[NSString alloc] initWithCharacters:reinterpret_cast<const unichar *>(value->str) length:value->length];
}

void downloadUpdate(Page &page, cef_download_item_t *item, cef_download_item_callback_t *control) {
    auto id = item->get_id(item);
    auto it = page.downloads.find(id);
    // Chromium may report progress before OnBeforeDownload has approved it.
    if (it == page.downloads.end()) {
        release(control);
        return;
    }
    auto &transfer = it->second;
    bool active = item->is_in_progress(item);
    auto raw = item->get_full_path(item);
    NSString *path = asString(raw);
    if (raw) cef_string_userfree_free(raw);
    NSString *status = item->is_complete(item) ? @"complete" : item->is_canceled(item) ? @"cancelled" :
        !active ? @"failed" : item->is_paused(item) ? @"paused" : @"running";
    NSString *name = item->is_complete(item) ? path.lastPathComponent : transfer.name;
    NSDictionary *entry = @{@"id": @(id), @"name": name.length ? name : @"下载文件",
        @"status": status, @"received": @(item->get_received_bytes(item)), @"total": @(item->get_total_bytes(item)),
        @"path": item->is_complete(item) ? path : @""};
    NSData *data = [NSJSONSerialization dataWithJSONObject:entry options:0 error:nil];
    if (notify && data) notify(page.id, "download", static_cast<const char *>(data.bytes), data.length);
    release(transfer.control);
    if (active) {
        transfer.control = control;
    } else {
        page.downloads.erase(it);
        release(control);
    }
}

#ifdef SOLOLAB_CHROMIUM_SMOKE
// Exercise the same Save As request as a release build. Only the selection
// itself is automated, and only in the disposable verifier's Downloads folder.
void chooseTestDownload(Page &page, const cef_string_t *suggested, cef_file_dialog_callback_t *callback) {
    if (page.downloads.empty() || [asString(suggested).lastPathComponent isEqualToString:@"dismiss.bin"]) {
        callback->cancel(callback);
        return;
    }
    static unsigned sequence;
    NSString *path = [NSString stringWithFormat:@"%@/Downloads/transfer-%d-%u.bin",
                      NSHomeDirectory(), page.id, ++sequence];
    cef_string_t target{};
    cef_string_from_utf8(path.UTF8String, strlen(path.UTF8String), &target);
    auto files = cef_string_list_alloc();
    cef_string_list_append(files, &target);
    callback->cont(callback, files);
    cef_string_list_free(files);
    cef_string_clear(&target);
}
#endif

void setupDownloads(Page &page) {
    page.client.get_download_handler = [](cef_client_t *c) { return owner(c).download.retain(); };
    page.download.can_download = [](cef_download_handler_t *, cef_browser_t *browser,
        const cef_string_t *url, const cef_string_t *) -> int {
        release(browser);
        return permitted(url, 2);
    };
    page.download.on_before_download = [](cef_download_handler_t *self, cef_browser_t *browser,
        cef_download_item_t *item, const cef_string_t *name, cef_before_download_callback_t *callback) -> int {
        auto &page = owner(self);
        auto url = item->get_url(item);
        bool ok = !page.removed && permitted(url, 2);
        if (url) cef_string_userfree_free(url);
        if (ok) {
            page.downloads[item->get_id(item)] = {asString(name), nullptr};
            callback->cont(callback, nullptr, 1);
        }
        release(browser);
        release(item);
        release(callback);
        return ok;
    };
    page.download.on_download_updated = [](cef_download_handler_t *self, cef_browser_t *browser,
        cef_download_item_t *item, cef_download_item_callback_t *callback) {
        if (item->is_valid(item)) downloadUpdate(owner(self), item, callback);
        else release(callback);
        release(browser);
        release(item);
    };
}

bool controlDownload(Page &page, const char *action, const char *data) {
    auto it = page.downloads.find(static_cast<uint32_t>(strtoul(data, nullptr, 10)));
    if (it == page.downloads.end() || !it->second.control) return false;
    auto control = it->second.control;
    if (!strcmp(action, "downloadCancel")) control->cancel(control);
    else if (!strcmp(action, "downloadPause")) control->pause(control);
    else if (!strcmp(action, "downloadResume")) control->resume(control);
    else return false;
    return true;
}
