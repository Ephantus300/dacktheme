import { localize } from '@deriv-com/translations';
import ApiHelpers from '../../../../services/api/api-helpers';
import DBotStore from '../../../dbot-store';
import { excludeOptionFromContextMenu, modifyContextMenu, runIrreversibleEvents } from '../../../utils';
/* eslint-disable */
const VH_BUTTON_IMG =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
        "<svg xmlns='http://www.w3.org/2000/svg' width='74' height='22'><rect x='.5' y='.5' width='73' height='21' rx='11' fill='white' stroke='#e5e7eb'/><text x='37' y='15' font-family='Arial,sans-serif' font-size='10.5' font-weight='700' fill='#d11' text-anchor='middle'>VH Settings</text></svg>"
    );

const openVhSettings = block => {
    if (document.getElementById('dt-vh-dialog')) return;
    const current = Number(block.data) || 2;
    const wrap = document.createElement('div');
    wrap.id = 'dt-vh-dialog';
    wrap.style.cssText =
        'position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif';
    wrap.innerHTML =
        "<div style='background:#fff;color:#111;width:min(300px,86vw);border-radius:14px;padding:14px;box-shadow:0 10px 34px rgba(0,0,0,.35)'>" +
        "<div style='font-weight:800;font-size:14px;margin-bottom:4px'>Virtual Hook settings</div>" +
        "<div style='font-size:11.5px;color:#555;margin-bottom:10px'>The bot places virtual trades first. After this many virtual losses in a row it places a real trade, then goes back to virtual after a win.</div>" +
        "<label style='font-size:12px;font-weight:700'>Virtual losses in a row</label>" +
        `<input id='dt-vh-n' type='number' min='1' max='50' step='1' value='${current}' style='width:100%;box-sizing:border-box;margin:5px 0 12px;padding:8px;border:1px solid #ccd;border-radius:8px;font-size:14px'/>` +
        "<div style='display:flex;gap:8px'>" +
        "<div id='dt-vh-cancel' style='flex:1;text-align:center;padding:9px;border-radius:9px;background:#eef1f7;font-weight:700;font-size:13px;cursor:pointer'>Cancel</div>" +
        "<div id='dt-vh-save' style='flex:1;text-align:center;padding:9px;border-radius:9px;background:#0b43b5;color:#fff;font-weight:700;font-size:13px;cursor:pointer'>Save</div>" +
        '</div></div>';
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener('click', e => {
        if (e.target === wrap) close();
    });
    wrap.querySelector('#dt-vh-cancel').addEventListener('click', close);
    wrap.querySelector('#dt-vh-save').addEventListener('click', () => {
        const n = Math.max(1, Math.min(50, Math.floor(Number(wrap.querySelector('#dt-vh-n').value) || 2)));
        const old_value = block.data;
        block.data = String(n);
        try {
            const ev = new window.Blockly.Events.BlockChange(block, 'data', null, old_value, block.data);
            window.Blockly.Events.fire(ev);
        } catch (e) {
            // ignore: the value is still stored on the block
        }
        close();
    });
};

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
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            previousStatement: null,
            nextStatement: null,
        });

        // Virtual Hook row: checkbox + "VH Settings" button (guarded so it can never break the block)
        try {
            const vh_row = this.appendDummyInput('VH_ROW');
            vh_row.appendField(localize('Virtual Hook:'));
            vh_row.appendField(new window.Blockly.FieldCheckbox('FALSE'), 'VH_ENABLED');
            vh_row.appendField(
                new window.Blockly.FieldImage(VH_BUTTON_IMG, 74, 22, 'VH Settings', () => openVhSettings(this))
            );
        } catch (e) {
            // eslint-disable-next-line no-console
            console.error('VH row failed', e);
        }

        this.setMovable(false);
        this.setDeletable(false);
    },
    customContextMenu(menu) {
        const menu_items = [localize('Enable Block'), localize('Disable Block')];
        excludeOptionFromContextMenu(menu, menu_items);
        modifyContextMenu(menu);
    },
    onchange(event) {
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

// Reads the Virtual Hook settings from the market block (used by bots such as Doller Bot)
window.Blockly.Blocks.vh_setting = {
    init() {
        this.jsonInit(this.definition());
    },
    definition() {
        return {
            message0: localize('VH setting {{ which }}', { which: '%1' }),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'WHICH',
                    options: [
                        [localize('enabled'), 'ENABLED'],
                        [localize('losses in a row'), 'LOSSES'],
                    ],
                },
            ],
            output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Reads the Virtual Hook settings from the market block.'),
            category: window.Blockly.Categories.Tick_Analysis,
        };
    },
    meta() {
        return {
            display_name: localize('VH setting'),
            description: localize('Reads the Virtual Hook settings from the market block.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.vh_setting = block => {
    const ws = block.workspace || window.Blockly.derivWorkspace;
    const market = ws?.getBlocksByType?.('trade_definition_market', false)?.[0];
    const which = block.getFieldValue('WHICH');
    let code = which === 'ENABLED' ? 'false' : '2';
    if (market) {
        code =
            which === 'ENABLED'
                ? market.getFieldValue('VH_ENABLED') === 'TRUE'
                    ? 'true'
                    : 'false'
                : String(Number(market.data) || 2);
    }
    return [code, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};
