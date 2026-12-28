// SPDX-License-Identifier: GPL-2.0-or-later
// Where things are. No Shell imports: preferences use it too.
import GLib from 'gi://GLib';

const under = (...parts) => GLib.build_filenamev(parts);

export const LIGHT_CACHE = under(GLib.get_user_cache_dir(), 'spaces', 'light');
export const DEPTH_CACHE = under(GLib.get_user_cache_dir(), 'spaces', 'depth');
const TOOLS = under(GLib.get_user_data_dir(), 'spaces', 'depth');
export const PYTHON = under(TOOLS, 'venv', 'bin', 'python');
export const MODEL = under(TOOLS, 'model.onnx');

export const modelInstalled = () => [PYTHON, MODEL].every(f => GLib.file_test(f, GLib.FileTest.EXISTS));
