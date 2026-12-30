// SPDX-License-Identifier: GPL-2.0-or-later
// GNOME's own surfaces in the look of Spaces, as a stylesheet on top of GNOME's theme. No Shell imports.
// St lets these rules win over every rule of the theme, whatever the selector, so a colour set here has to be set
// for each state too. Sizes are left alone except where corners have to fit into each other.
import {CLEAR, legible, RADIUS, rgba, SPACE} from '../../ui/tokens.js';

const FOCUS = t => `box-shadow: inset 0 0 0 2px ${rgba(t.accent, 1)} !important;`;
const each = (list, state = '') => list.split(', ').map(s => s + state).join(', ');

// Everything that can be pressed: rest, hover, pressed, on, focus, off
function pressable(selector, t, {rest = t.fill, hover = t.fillHover, on = true} = {}) {
    const accent = rgba(t.accent, 1);
    const lit = rgba(t.accentHover, 1);
    return `
${each(selector)} { color: ${t.text}; background-color: ${rest}; }
${each(selector, ':hover')} { color: ${t.text}; background-color: ${hover}; }
${each(selector, ':selected')}, ${each(selector, ':active')} { color: ${t.text}; background-color: ${t.fillPressed}; }
${on ? `${each(selector, ':checked')} { color: ${rgba(t.onAccent, 1)}; background-color: ${accent}; }
${each(selector, ':checked:hover')}, ${each(selector, ':checked:active')} { color: ${rgba(t.onAccent, 1)}; background-color: ${lit}; }` : ''}
${each(selector, ':focus')} { ${FOCUS(t)} }
${each(selector, ':insensitive')} { color: ${t.textOff}; background-color: ${rest}; }`;
}

// The switches and check boxes of GNOME are pictures. {name: svg}; the names are the keys of `pictures` below
export function pictures(t) {
    const [accent, on, ink] = [t.accent, t.onAccent, t.ink].map(c => `rgb(${c.map(Math.round).join(',')})`);
    const line = t.highContrast ? 0.9 : 0.35;
    const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`;
    const box = (fill, stroke, width = 1.5) =>
        `<rect x="2" y="2" width="20" height="20" rx="6" ${fill} ${stroke} stroke-width="${width}"/>`;
    const tick = `<path d="M7 12.3l3.4 3.4L17 9" fill="none" stroke="${on}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    const empty = `fill="${ink}" fill-opacity="0.06"`;
    return {
        toggleOn: svg(46, 26, `<rect width="46" height="26" rx="13" fill="${accent}"/><circle cx="33" cy="13" r="9.5" fill="${on}"/>`),
        toggleOff: svg(46, 26, `<rect x="0.75" y="0.75" width="44.5" height="24.5" rx="12.25" fill="${ink}" fill-opacity="0.12" ` +
            `stroke="${ink}" stroke-opacity="${line}" stroke-width="1.5"/><circle cx="13" cy="13" r="7.5" fill="${ink}" fill-opacity="0.86"/>`),
        boxOff: svg(24, 24, box(empty, `stroke="${ink}" stroke-opacity="${line}"`)),
        boxOffFocus: svg(24, 24, box(empty, `stroke="${accent}"`, 2.5)),
        boxOn: svg(24, 24, box(`fill="${accent}"`, `stroke="${accent}"`) + tick),
        boxOnFocus: svg(24, 24, box(`fill="${accent}"`, `stroke="${ink}"`, 2.5) + tick),
        // the lume under the chosen one, for something about square
        lume: svg(100, 100, `<rect x="38" y="94" width="24" height="3" rx="1.5" fill="${accent}"/>`),
    };
}

// t: the current tokens. o: the same for the overview, which is dark in both appearances. files: {name: path} of pictures()
export function surfaces(t, o, files) {
    const accent = rgba(t.accent, 1);
    const on = rgba(t.onAccent, 1);
    const url = name => `url("file://${files[name]}")`;
    const shadow = (y, blur, k = 1) => `0 ${y}px ${blur}px rgba(0, 0, 0, ${(t.shadow * k).toFixed(2)})`;
    const card = {rest: t.card, hover: t.cardHover, on: false};
    // GNOME's high contrast theme outlines everything; its other themes leave faint lines that only blur ours
    const flat = t.highContrast ? '' : 'border-color: transparent; box-shadow: none;';
    const surface = `background-color: ${t.surface}; border: 1px solid ${t.hairline}; color: ${t.text};`;
    return `
/* menus */
.popup-menu-content, .candidate-popup-content { ${surface} border-radius: ${RADIUS.l}px; padding: 6px; box-shadow: ${shadow(8, 24, 0.9)}; }
.popup-menu, .popup-sub-menu .popup-menu-item, .popup-menu-item, .popup-inactive-menu-item { color: ${t.text}; }
.popup-menu-item { background-color: transparent; border-radius: ${RADIUS.m}px; }
.popup-menu-item:hover, .popup-menu-item:focus { background-color: ${t.fillHover}; color: ${t.text}; }
.popup-menu-item:active { background-color: ${t.fillPressed}; color: ${t.text}; }
.popup-menu-item:checked { background-color: ${t.fill}; color: ${t.text}; border-radius: ${RADIUS.m}px ${RADIUS.m}px 0 0 !important; }
.popup-menu-item:insensitive { background-color: transparent; color: ${t.textOff}; }
.popup-inactive-menu-item, .popup-inactive-menu-item:insensitive { color: ${t.text}; }
.popup-sub-menu { background-color: ${t.fill}; border-radius: 0 0 ${RADIUS.m}px ${RADIUS.m}px; }
.popup-separator-menu-item, .popup-separator-menu-item:hover { background-color: transparent; }
.popup-separator-menu-item .popup-separator-menu-item-separator { background-color: ${t.hairline}; }
.candidate-index { color: ${t.textSoft}; }
.candidate-box:selected { background-color: ${accent}; color: ${on}; }
.toggle-switch { color: ${t.text}; background-image: ${url('toggleOff')}; }
.toggle-switch:checked { color: ${on}; background-image: ${url('toggleOn')}; }
.check-box StBin { background-image: ${url('boxOff')}; }
.check-box:focus StBin { background-image: ${url('boxOffFocus')}; }
.check-box:checked StBin { background-image: ${url('boxOn')}; }
.check-box:focus:checked StBin { background-image: ${url('boxOnFocus')}; }
.slider { color: ${t.dark ? t.text : '#ffffff'}; -slider-handle-border-width: 1px; -slider-handle-border-color: ${t.dark ? 'transparent' : t.textOff}; -barlevel-height: 4px; -barlevel-background-color: ${t.fillPressed}; -barlevel-active-background-color: ${accent}; }

/* buttons */
.button, .modal-dialog-linked-button { border-radius: ${RADIUS.m}px; }
${pressable('.button, .icon-button, .message-expand-button, .message-close-button, .modal-dialog-linked-button, .notification-button', t)}
${pressable('.button.flat, .icon-button.flat, .calendar .pager-button', t, {rest: 'transparent'})}
.button.default, .button:default, .icon-button.default, .modal-dialog-linked-button:default { background-color: ${accent}; color: ${on}; }
.button.default:hover, .button:default:hover, .icon-button.default:hover, .modal-dialog-linked-button:default:hover,
.modal-dialog-linked-button:default:active { background-color: ${rgba(t.accentHover, 1)}; color: ${on}; }
.modal-dialog-linked-button:default:focus { box-shadow: inset 0 0 0 2px ${t.text} !important; }

/* quick settings: three radii that fit into each other */
.quick-settings { border-radius: ${RADIUS.xl}px; padding: ${SPACE.l}px; }
.quick-toggle, .quick-menu-toggle { border-radius: ${RADIUS.m}px; }
.quick-menu-toggle .quick-toggle:ltr { border-radius: ${RADIUS.m}px 0 0 ${RADIUS.m}px; }
.quick-menu-toggle .quick-toggle:rtl { border-radius: 0 ${RADIUS.m}px ${RADIUS.m}px 0; }
.quick-menu-toggle .quick-toggle:ltr:last-child, .quick-menu-toggle .quick-toggle:rtl:last-child { border-radius: ${RADIUS.m}px; }
.quick-menu-toggle .quick-toggle-arrow { border-color: ${t.hairline}; }
.quick-menu-toggle .quick-toggle-arrow:checked { border-color: ${rgba(t.onAccent, 0.25)}; }
.quick-menu-toggle .quick-toggle-arrow:ltr { border-radius: 0 ${RADIUS.m}px ${RADIUS.m}px 0; }
.quick-menu-toggle .quick-toggle-arrow:rtl { border-radius: ${RADIUS.m}px 0 0 ${RADIUS.m}px; }
.quick-slider .slider-bin, .quick-slider .slider-bin:hover { background-color: transparent; }
.quick-slider .slider-bin:focus { background-color: ${t.fill}; ${FOCUS(t)} }
.quick-toggle-menu, .quick-toggle-menu:hover, .quick-toggle-menu:focus, .quick-toggle-menu:active, .quick-toggle-menu:insensitive {
  background-color: ${t.solid}; border: 1px solid ${t.hairline}; color: ${t.text}; border-radius: ${RADIUS.l}px; }
.quick-toggle-menu .header .icon { background-color: ${t.fillHover}; color: ${t.text}; }
.quick-toggle-menu .header .icon.active { background-color: ${accent}; color: ${on}; }
.background-apps-quick-toggle { background-color: transparent; }

/* calendar and messages */
.datemenu-popover { border-radius: ${RADIUS.xl}px; padding: ${SPACE.m}px; }
.calendar, .calendar:hover, .calendar:focus { background-color: transparent; color: ${t.text}; }
${pressable('.datemenu-today-button', t, {rest: 'transparent', on: false})}
${pressable('.events-button, .world-clocks-button, .weather-button, .message', t, card)}
.datemenu-today-button, .events-button, .world-clocks-button, .weather-button, .message { border-radius: ${RADIUS.m}px; ${flat} }
.datemenu-today-button:insensitive, .datemenu-today-button:insensitive .day-label, .datemenu-today-button:insensitive .date-label { color: ${t.textSoft}; }
.calendar .calendar-month-header .calendar-month-label { color: ${t.text} !important; background-color: transparent; }
.calendar .calendar-day-heading, .calendar .calendar-day-heading:hover { color: ${t.textSoft}; background-color: transparent; }
${pressable('.calendar .calendar-day', t, {rest: 'transparent', on: false})}
.calendar .calendar-day.calendar-weekend { color: ${t.textSoft}; }
.calendar .calendar-day.calendar-other-month, .calendar .calendar-day.calendar-other-month.calendar-weekend { color: ${t.textOff}; }
.calendar .calendar-day:selected { box-shadow: inset 0 0 0 1px ${accent}; }
.calendar .calendar-day.calendar-today, .calendar .calendar-day.calendar-today:hover,
.calendar .calendar-day.calendar-today:selected { background-color: ${accent}; color: ${on} !important; }
.calendar .calendar-week-number { color: ${t.textSoft}; background-color: ${t.fill}; }
.events-button .events-box .events-title, .events-button .event-time, .events-button .event-placeholder,
.world-clocks-button .world-clocks-header, .world-clocks-button .world-clocks-timezone,
.weather-button .weather-header { color: ${t.textSoft}; }
.message-list { border-color: ${t.hairline}; }
.message-list .message-list-placeholder { color: ${t.textSoft}; }
.message-list-controls .dnd-button:focus { border-color: ${accent}; }
.message .message-header, .message .message-header .event-time { color: ${t.textSoft}; }
.message .message-box .message-icon.message-themed-icon { background-color: ${t.fillHover}; }
.message-media-control { color: ${t.text}; }
.message-media-control:hover { background-color: ${t.fillHover}; color: ${t.text}; }
.message-media-control:active { background-color: ${t.fillPressed}; color: ${t.text}; }
.message-media-control:insensitive { color: ${t.textOff}; }
.notification-button:first-child:ltr, .notification-button:last-child:rtl { border-radius: 0 0 0 ${RADIUS.m - 1}px; }
.notification-button:last-child:ltr, .notification-button:first-child:rtl { border-radius: 0 0 ${RADIUS.m - 1}px 0; }
.notification-button:first-child:last-child { border-radius: 0 0 ${RADIUS.m - 1}px ${RADIUS.m - 1}px; }
.notification-banner, .notification-banner:hover, .notification-banner:focus, .notification-banner:active {
  ${surface} border-radius: ${RADIUS.l}px; box-shadow: ${shadow(6, 16, 0.8)}; margin: ${SPACE.s}px ${SPACE.xl}px ${SPACE.xl}px; }
.notification-banner .notification-button:first-child:ltr, .notification-banner .notification-button:last-child:rtl { border-radius: 0 0 0 ${RADIUS.l - 1}px; }
.notification-banner .notification-button:last-child:ltr, .notification-banner .notification-button:first-child:rtl { border-radius: 0 0 ${RADIUS.l - 1}px 0; }
.notification-banner .notification-button:first-child:last-child { border-radius: 0 0 ${RADIUS.l - 1}px ${RADIUS.l - 1}px; }

/* what appears in the middle of the screen */
.osd-window, .resize-popup, .workspace-switcher { ${surface} border-radius: ${RADIUS.xl}px; box-shadow: ${shadow(8, 24, 0.9)}; }
.osd-window .level { -barlevel-height: 4px; -barlevel-background-color: ${t.fillPressed}; -barlevel-active-background-color: ${accent}; }
.ws-switcher-indicator { background-color: ${t.textOff}; }
.ws-switcher-indicator:active { background-color: ${accent}; }
.switcher-list { ${surface} border-radius: ${RADIUS.xl}px; padding: ${SPACE.m}px; box-shadow: ${shadow(12, 36)}; }
.switcher-list .item-box, .switcher-list .item-box:hover, .switcher-list .item-box:active {
  background-color: transparent; color: ${t.text}; border-radius: 14px; padding: 8px 8px 14px; }
.switcher-list .item-box:selected, .switcher-list .item-box:highlighted, .switcher-list .item-box:selected:hover {
  background-color: ${t.fillHover}; color: ${t.text}; background-image: ${url('lume')}; background-size: contain; }
.switcher-list .separator { background: ${t.hairline}; }
.switcher-arrow { color: ${t.textSoft}; }
.switcher-arrow:highlighted { color: ${accent}; }
.modal-dialog { ${surface} background-color: ${t.solid}; border-radius: ${RADIUS.xl}px; box-shadow: ${shadow(18, 48, 1.2)}; }
.modal-dialog .modal-dialog-linked-button { padding: 10px ${SPACE.m}px; margin: 0 6px ${SPACE.m}px !important; border-radius: 14px; }
.modal-dialog .modal-dialog-linked-button:first-child:ltr, .modal-dialog .modal-dialog-linked-button:last-child:rtl {
  margin-left: ${SPACE.m}px !important; border-radius: 14px; }
.modal-dialog .modal-dialog-linked-button:last-child:ltr, .modal-dialog .modal-dialog-linked-button:first-child:rtl {
  margin-right: ${SPACE.m}px !important; border-radius: 14px; }
.modal-dialog .modal-dialog-linked-button:first-child:last-child { margin: 0 ${SPACE.m}px ${SPACE.m}px !important; border-radius: 14px; }
.run-dialog .run-dialog-description, .dialog-list .dialog-list-item-description { color: ${t.textSoft}; }
.modal-dialog StEntry { background-color: ${t.fill}; border: 1px solid ${t.hairline}; border-radius: ${RADIUS.m}px; color: ${t.text};
  caret-color: ${accent}; selection-background-color: ${accent}; selected-color: ${on}; }
.modal-dialog StEntry:focus { ${FOCUS(t)} }

/* Ubuntu's theme makes all text equally light; titles need to lead */
.message-title, .message-dialog-title, .quick-toggle-menu .header .title, .events-title, .calendar-month-label { font-weight: 700 !important; }

/* overview */
.search-entry { background-color: ${o.fill}; border: 1px solid ${o.hairline}; border-radius: ${RADIUS.l}px; color: ${o.text};
  caret-color: ${rgba(o.accent, 1)}; selection-background-color: ${rgba(o.accent, 1)}; selected-color: ${rgba(o.onAccent, 1)}; }
.search-entry:hover { background-color: ${o.fillHover}; color: ${o.text}; }
.search-entry:focus { background-color: ${o.fill}; color: ${o.text}; ${FOCUS(o)} }
.search-entry StLabel.hint-text, .search-entry .search-entry-icon { color: ${o.textSoft}; }
.search-section-content { background-color: ${o.fill}; border: 1px solid ${o.hairline}; border-radius: ${RADIUS.xl}px; color: ${o.text}; }
${pressable('.list-search-result, .grid-search-result, .search-provider-icon', o, {rest: 'transparent', on: false})}
.list-search-result, .grid-search-result, .search-provider-icon { border-radius: 14px; }
.list-search-result .list-search-result-description { color: ${o.textSoft}; }
.search-statustext { color: ${o.textSoft}; }

${t.optical ? `/* with optical glass behind them */
${each('.popup-menu-content.sp-glassed, .candidate-popup-content.sp-glassed, .osd-window.sp-glassed, .resize-popup.sp-glassed, .workspace-switcher.sp-glassed, .switcher-list.sp-glassed')} { ${CLEAR} }
${['', ':hover', ':focus', ':active'].map(s => `.notification-banner.sp-glassed${s}`).join(', ')} { ${CLEAR} }` : ''}

/* GNOME's accent, where it marks the active thing */
.workspace-thumbnail-indicator { border-color: ${rgba(o.accent, 1)}; }
#dash .dash-item-container .app-grid-running-dot, .app-well-app-running-dot { background-color: ${rgba(o.accent, 1)}; }
.tile-preview { background-color: ${rgba(t.accent, 0.25)}; border: 1px solid ${accent}; }
`;
}

// ink: [r, g, b] of the text while the panel is clear, or null when it is always solid
// painted: AdaptivePanel paints the background
export function panel(t, o, ink, painted) {
    const states = (where, ink) => {
        const at = (selector, states) => states.map(s => `${where} ${selector[0]}${s}${selector[1]}`).join(', ');
        const text = rgba(ink, 1);
        const wash = alpha => `box-shadow: inset 0 0 0 100px ${rgba(ink, alpha)};`;
        const targets = [['.panel-button', ''], ['.panel-button.clock-display', ' .clock']];
        return `
${where} .panel-button { color: ${text}; border-radius: ${RADIUS.s + 2}px; }
${where} .panel-button.clock-display .clock { border-radius: ${RADIUS.s + 2}px; }
${where} .panel-button#panelActivities .workspace-dot { background-color: ${text}; }
${targets.map(s => `${at(s, [':hover', ':focus'])} { ${wash(0.13)} }
${at(s, [':active', ':checked'])} { ${wash(0.2)} }`).join('\n')}`;
    };
    // red and orange mean that somebody may be watching: never washed out by the rules above
    const warnings = [['.screen-recording-indicator', '#c7162b'], ['.screen-sharing-indicator', '#b34700']]
        .map(([name, colour]) => ['', ':hover', ':focus', ':active', ':checked'].map(s => `#panel .panel-button${name}${s}`).join(', ') +
            ` { color: #ffffff; box-shadow: inset 0 0 0 100px ${colour}; }`).join('\n');
    return `
#panel { background-color: ${painted ? 'transparent' : t.solid}; box-shadow: inset 0 -1px 0 0 ${t.hairline}; }
#panel .privacy-indicator { color: ${rgba(legible([249, 155, 17], t.worst), 1)}; }
${states('#panel', t.ink)}
${ink ? `#panel.sp-panel-clear { box-shadow: none; }
${states('#panel.sp-panel-clear', ink)}` : ''}
#panel:overview { background-color: transparent; box-shadow: none; }
${states('#panel:overview', o.ink)}
${warnings}
`;
}
