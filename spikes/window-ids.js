console.log('SPACES-IDS', JSON.stringify(global.display.list_all_windows().map(w => [Shell.WindowTracker.get_default().get_window_app(w)?.get_id(), w.get_wm_class(), w.get_sandboxed_app_id()])))
