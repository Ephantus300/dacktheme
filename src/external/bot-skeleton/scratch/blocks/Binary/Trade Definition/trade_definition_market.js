import { localize } from '@deriv-com/translations';
import ApiHelpers from '../../../../services/api/api-helpers';
import DBotStore from '../../../dbot-store';
import { excludeOptionFromContextMenu, modifyContextMenu, runIrreversibleEvents } from '../../../utils';
/* eslint-disable */

// ---- Virtual Hook row (checkbox + "VH Settings" button) -------------------------------------------
// The row is plain label fields (safe for importing bots). The checkbox and button are drawn on top
// of the row after the block renders, and every step is guarded so it can never break a bot import.
const VH_DEFAULTS = { on: false, steps: 3, wins: 1, stake: 0.35 };
const VH_TOKEN_KEY = 'dt_vh_token';
const NBSP = '\u00A0';

const readVh = block => {
    let saved = {};
    try {
        saved = JSON.parse(block.data || '{}') || {};
    } catch (e) {
        saved = {};
    }
    return { ...VH_DEFAULTS, ...saved };
};

const writeVh = (block, value) => {
    const old_value = block.data;
    block.data = JSON.stringify(value);
    try {
        window.Blockly.Events.fire(new window.Blockly.Events.BlockChange(block, 'data', null, old_value, block.data));
    } catch (e) {
        // value is still stored on the block
    }
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (name, attrs = {}) => {
    const el = document.createElementNS(SVG_NS, name);
    Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
    return el;
};

const openVhSettings = block => {
    if (document.getElementById('dt-vh-dialog')) return;
    const cur = readVh(block);
    let token = '';
    try {
        token = localStorage.getItem(VH_TOKEN_KEY) || '';
    } catch (e) {
        token = '';
    }
    const wrap = document.createElement('div');
    wrap.id = 'dt-vh-dialog';
    wrap.style.cssText =
        'position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif';
    const inp =
        'width:96px;box-sizing:border-box;padding:6px 8px;border:1px solid #d5d9e0;border-radius:6px;font-size:12px;color:#111;background:#fff';
    const row = (label, control) =>
        `<div style='display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px'><div style='font-size:12px;color:#222;flex:1'>${label}</div>${control}</div>`;
    wrap.innerHTML =
        "<div style='background:#fff;color:#111;width:min(300px,88vw);border-radius:12px;padding:14px 14px 12px;box-shadow:0 10px 34px rgba(0,0,0,.35)'>" +
        "<div style='display:flex;justify-content:space-between;align-items:center'><div style='font-weight:700;font-size:14px'>Virtual Hook settings</div><div id='dt-vh-x' style='font-size:20px;line-height:1;cursor:pointer;padding:0 4px'>&times;</div></div>" +
        row(
            'Enable Virtual Hook',
            `<input id='dt-vh-on' type='checkbox' ${cur.on ? 'checked' : ''} style='width:18px;height:18px;margin-right:4px'/>`
        ) +
        row('Max virtual loss steps', `<input id='dt-vh-steps' type='number' min='1' step='1' value='${cur.steps}' style='${inp}'/>`) +
        row(
            'Required real wins before re-enable',
            `<input id='dt-vh-wins' type='number' min='1' step='1' value='${cur.wins}' style='${inp}'/>`
        ) +
        row('Virtual stake', `<input id='dt-vh-stake' type='number' min='0.35' step='0.01' value='${cur.stake}' style='${inp}'/>`) +
        row('VH token', `<input id='dt-vh-token' type='password' autocomplete='off' value='' placeholder='${token ? 'saved' : 'token'}' style='${inp}'/>`) +
        "<div style='display:flex;justify-content:flex-end;gap:8px;margin-top:14px;border-top:1px solid #eee;padding-top:10px'>" +
        "<div id='dt-vh-cancel' style='padding:7px 12px;border-radius:6px;background:#f1f2f4;border:1px solid #ddd;font-size:12px;cursor:pointer'>Cancel</div>" +
        "<div id='dt-vh-save' style='padding:7px 14px;border-radius:6px;background:#2f7bf5;color:#fff;font-size:12px;cursor:pointer'>Save</div>" +
        '</div></div>';
    document.body.appendChild(wrap);
    const q = id => wrap.querySelector(id);
    const close = () => wrap.remove();
    wrap.addEventListener('click', e => {
        if (e.target === wrap) close();
    });
    q('#dt-vh-x').addEventListener('click', close);
    q('#dt-vh-cancel').addEventListener('click', close);
    q('#dt-vh-save').addEventListener('click', () => {
        const num = (id, fallback, min) => {
            const n = Number(q(id).value);
            return Number.isFinite(n) && n >= min ? n : fallback;
        };
        const next = {
            on: q('#dt-vh-on').checked,
            steps: Math.floor(num('#dt-vh-steps', VH_DEFAULTS.steps, 1)),
            wins: Math.floor(num('#dt-vh-wins', VH_DEFAULTS.wins, 1)),
            stake: num('#dt-vh-stake', VH_DEFAULTS.stake, 0.35),
        };
        writeVh(block, next);
        const t = q('#dt-vh-token').value.trim();
        if (t) {
            try {
                localStorage.setItem(VH_TOKEN_KEY, t);
            } catch (e) {
                // ignore
            }
        }
        try {
            block.dtVhRedraw?.();
        } catch (e) {
            // ignore
        }
        close();
    });
};

const buildVhOverlay = block => {
    const spacer = block.getField('VH_SPACE');
    const root = spacer?.getSvgRoot?.();
    if (!root || root.querySelector('.dt-vh-overlay')) return !!root;
    const text = root.querySelector('text');
    let mid = 10;
    try {
        const bb = text.getBBox();
        mid = bb.y + bb.height / 2;
    } catch (e) {
        mid = 10;
    }
    const g = svgEl('g', { class: 'dt-vh-overlay' });
    g.style.cursor = 'pointer';

    const box = svgEl('rect', { x: 2, y: mid - 8, width: 16, height: 16, rx: 3, fill: '#fff', stroke: '#9aa3b2' });
    const tick = svgEl('path', {
        d: `M5 ${mid} l3.5 3.5 l6 -7`,
        fill: 'none',
        stroke: '#fff',
        'stroke-width': 2.2,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
    });
    const btn_bg = svgEl('rect', {
        x: 26,
        y: mid - 11,
        width: 78,
        height: 22,
        rx: 11,
        fill: '#fff',
        stroke: '#e3e6ec',
    });
    const btn_text = svgEl('text', {
        x: 65,
        y: mid + 3.6,
        'text-anchor': 'middle',
        'font-size': 10.5,
        'font-weight': 700,
        fill: '#d11',
        'font-family': 'Arial, sans-serif',
    });
    btn_text.textContent = 'VH Settings';
    btn_text.style.pointerEvents = 'none';

    const box_hit = svgEl('rect', { x: 0, y: mid - 11, width: 22, height: 22, fill: 'transparent' });
    const btn_hit = svgEl('rect', { x: 24, y: mid - 12, width: 82, height: 24, fill: 'transparent' });
    [g].forEach(el => {
        ['pointerdown', 'mousedown', 'touchstart'].forEach(ev =>
            el.addEventListener(ev, e => e.stopPropagation(), { passive: true })
        );
    });
    box_hit.addEventListener('click', e => {
        e.stopPropagation();
        const cur = readVh(block);
        writeVh(block, { ...cur, on: !cur.on });
        block.dtVhRedraw?.();
    });
    btn_hit.addEventListener('click', e => {
        e.stopPropagation();
        openVhSettings(block);
    });

    g.append(box, tick, btn_bg, btn_text, box_hit, btn_hit);
    root.appendChild(g);
    block.dtVhBox = box;
    block.dtVhTick = tick;
    block.dtVhRedraw = () => {
        const on = readVh(block).on;
        box.setAttribute('fill', on ? '#2f7bf5' : '#fff');
        box.setAttribute('stroke', on ? '#2f7bf5' : '#9aa3b2');
        tick.style.display = on ? 'block' : 'none';
    };
    block.dtVhRedraw();
    return true;
};

const ensureVhOverlay = block => {
    try {
        if (!block.workspace || !block.rendered) return;
        if (!buildVhOverlay(block)) {
            setTimeout(() => ensureVhOverlay(block), 400);
        }
    } catch (e) {
        // never let the VH row affect the bot
    }
};
// ---------------------------------------------------------------------------------------------------
window.Blockly.Blocks.trade_definition_market = {
    init() {
        this.jsonInit({
            message0: localize('Market: {{ input_market }} > {{ input_submarket }} > {{ input_symbol }}', {
                input_market: '%1',
                input_submarket: '%2',
                input_symbol: '%3',
            }),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'MARKET_LIST',
                    options: [['', '']],
                },
                {
                    type: 'field_dropdown',
                    name: 'SUBMARKET_LIST',
                    options: [['', '']],
                },
                {
                    type: 'field_dropdown',
                    name: 'SYMBOL_LIST',
                    options: [['', '']],
                },
            ],
            message1: '%1 %2',
            args1: [
                { type: 'field_label', name: 'VH_LABEL', text: localize('Virtual Hook:') },
                { type: 'field_label', name: 'VH_SPACE', text: NBSP.repeat(34) },
            ],
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            previousStatement: null,
            nextStatement: null,
        });

        this.setMovable(false);
        this.setDeletable(false);
        [300, 1200, 3000].forEach(ms => setTimeout(() => ensureVhOverlay(this), ms));
    },
    customContextMenu(menu) {
        const menu_items = [localize('Enable Block'), localize('Disable Block')];
        excludeOptionFromContextMenu(menu, menu_items);
        modifyContextMenu(menu);
    },
    onchange(event) {
        ensureVhOverlay(this);
        const allowed_events = ['BLOCK_CREATE', 'BLOCK_CHANGE', 'BLOCK_DRAG'];
        const is_allowed_event =
            allowed_events.findIndex(event_name => event.type === window.Blockly.Events[event_name]) !== -1;

        if (
            !this.workspace ||
            window.Blockly.derivWorkspace.isFlyoutVisible ||
            this.workspace.isDragging() ||
            !is_allowed_event
        ) {
            return;
        }

        this.enforceLimitations();

        const { active_symbols } = ApiHelpers?.instance ?? {};
        if (!active_symbols) return;

        const market_dropdown = this.getField('MARKET_LIST');
        const submarket_dropdown = this.getField('SUBMARKET_LIST');
        const symbol_dropdown = this.getField('SYMBOL_LIST');
        const market = market_dropdown.getValue();
        const submarket = submarket_dropdown.getValue();
        const symbol = symbol_dropdown.getValue();

        const market_options = active_symbols.getMarketDropdownOptions();

        const populateMarketDropdown = () => {
            market_dropdown?.updateOptions(market_options, {
                default_value: market,
                should_pretend_empty: true,
                event_group: event.group,
            });
        };

        if (event.type === window.Blockly.Events.BLOCK_CREATE && event.ids.includes(this.id)) {
            populateMarketDropdown();
        } else if (event.type === window.Blockly.Events.BLOCK_CHANGE && event.blockId === this.id) {
            if (event.name === 'MARKET_LIST') {
                submarket_dropdown.updateOptions(active_symbols.getSubmarketDropdownOptions(market), {
                    default_value: submarket,
                    should_pretend_empty: true,
                    event_group: event.group,
                });
            } else if (event.name === 'SUBMARKET_LIST') {
                symbol_dropdown.updateOptions(active_symbols.getSymbolDropdownOptions(submarket), {
                    default_value: symbol,
                    should_pretend_empty: true,
                    event_group: event.group,
                });
            } else if (event.name === 'SYMBOL_LIST') {
                const new_symbol = symbol_dropdown.getValue();
                DBotStore.instance.dashboard.setBotBuilderSymbol(new_symbol);
            }
        } else if (
            event.type === window.Blockly.Events.BLOCK_DRAG &&
            !event.isStart &&
            event.blockId === this.getRootBlock().id
        ) {
            if (market_dropdown.isEmpty() || submarket_dropdown.isEmpty() || symbol_dropdown.isEmpty()) {
                populateMarketDropdown();
            }
        }
    },
    enforceLimitations() {
        runIrreversibleEvents(() => {
            if (!this.isDescendantOf('trade_definition')) {
                this.unplug(false); // Unplug without reconnecting siblings

                const top_blocks = this.workspace.getTopBlocks();
                const trade_definition_block = top_blocks.find(block => block.type === 'trade_definition');

                // Reconnect self to trade definition block.
                if (trade_definition_block) {
                    const connection = trade_definition_block.getLastConnectionInStatement('TRADE_OPTIONS');
                    if (connection) {
                        connection.connect(this.previousConnection);
                    }
                } else {
                    this.dispose();
                }
            }
            // These blocks cannot be disabled.
            else if (this.disabled) {
                this.setDisabled(false);
            }
        });
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.trade_definition_market = () => {};
