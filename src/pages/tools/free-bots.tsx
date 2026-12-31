import { useEffect, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useStore } from '@/hooks/useStore';
import { LV_BOT_XML, WANJO_PRINTER_XML, WANJOBOT11_XML, DIGIT_PRINTER_1_XML, EVEN_ODD_ENTRY_XML, WANJOBOT_XML, WANJOPRINTER_2027_XML, TWO_ENTRY_XML, TWO_ENTRY_EVEN_ODD_XML } from './free-bots-data';
import LvVersion1 from './lv-version-1';
import LvVersion2 from './lv-version-2';
import cardImg from './bot-card.jpg';
import imgGreen from './bot-card-green.jpg';
import imgBlue from './bot-card-blue.jpg';
import imgIndigo from './bot-card-indigo.jpg';
import imgRed from './bot-card-red.jpg';
import './tools.scss';
import './free-bots.scss';

type TBot = { name: string; file: string; description?: string; xml?: string; accent?: string; img?: string; tool?: string };
const ACCENTS = ['green', 'indigo', 'red', 'blue'];
const ACCENT_IMG: Record<string, string> = { green: imgGreen, blue: imgBlue, indigo: imgIndigo, red: imgRed };

const BUILTIN: TBot[] = [
    {
        name: 'Over with entry',
        file: 'lv-bot',
        xml: LV_BOT_XML,
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: 'wanjo printer',
        file: 'wanjo-printer',
        xml: WANJO_PRINTER_XML,
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: 'wanjobot11',
        file: 'wanjobot11',
        xml: WANJOBOT11_XML,
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: 'digit printer 1',
        file: 'digit-printer-1',
        xml: DIGIT_PRINTER_1_XML,
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: 'even odd entry',
        file: 'even-odd-entry',
        xml: EVEN_ODD_ENTRY_XML,
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: 'wanjobot',
        file: 'wanjobot',
        xml: WANJOBOT_XML,
        accent: 'red',
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: 'wanjoprinter 2027',
        file: 'wanjoprinter-2027',
        xml: WANJOPRINTER_2027_XML,
        accent: 'indigo',
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: '2 entry',
        file: 'two-entry',
        xml: TWO_ENTRY_XML,
        accent: 'blue',
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: '2 entry even odd',
        file: 'two-entry-even-odd',
        xml: TWO_ENTRY_EVEN_ODD_XML,
        accent: 'green',
        description: "Edit this bot's settings in Bot Builder.",
    },
    {
        name: 'Lv version 1',
        file: 'lv-version-1',
        tool: 'lv-version-1',
        accent: 'red',
        description: '',
    },
    {
        name: 'Lv version 2',
        file: 'lv-version-2',
        tool: 'lv-version-2',
        accent: 'red',
        description: '',
    },
];

const FreeBots = ({ handleTabChange }: { handleTabChange: (tab: number) => void }) => {
    const { load_modal } = useStore();
    const [bots, setBots] = useState<TBot[]>([]);
    const [msg, setMsg] = useState('');
    const [tool, setTool] = useState('');

    useEffect(() => {
        fetch('/bots/index.json')
            .then(r => r.json())
            .then((list: TBot[]) => setBots([...BUILTIN, ...(Array.isArray(list) ? list.filter(b => !BUILTIN.some(x => x.file === b.file)) : [])]))
            .catch(() => setBots(BUILTIN));
    }, []);

    const openBot = async (bot: TBot) => {
        if (bot.tool) {
            setTool(bot.tool);
            return;
        }
        try {
            setMsg(`Opening ${bot.name}...`);
            const xml = bot.xml ?? (await (await fetch(`/bots/${bot.file}`)).text());
            handleTabChange(1);
            setTimeout(async () => {
                await load_modal.loadStrategyToBuilder({ id: uuidv4(), name: bot.name, save_type: 'local', timestamp: Date.now(), xml });
                setMsg('');
            }, 600);
        } catch {
            setMsg('Could not open that bot.');
        }
    };

    if (tool === 'lv-version-1') return <LvVersion1 onBack={() => setTool('')} />;
    if (tool === 'lv-version-2') return <LvVersion2 onBack={() => setTool('')} />;

    return (
        <div className='dt-tool fb'>
            {bots.length === 0 && <div className='dt-panel'>No bots have been added yet.</div>}
            {bots.map((b, i) => {
                const accent = b.accent || ACCENTS[i % ACCENTS.length];
                return (
                <div className='fb-card' key={b.file}>
                    <div className='fb-img'>
                        <img src={ACCENT_IMG[accent] || b.img || cardImg} alt='' />
                        <div className='fb-sign'>{b.name}</div>
                    </div>
                    <div className='fb-meta'>OPEN ACCESS</div>
                    <div className='fb-name'>{b.name}</div>
                    {b.description !== '' && <p className='fb-desc'>{b.description || "Edit this bot's settings in Bot Builder."}</p>}
                    <button type='button' className={`fb-btn fb-btn--${accent}`} onClick={() => openBot(b)}>
                        <svg viewBox='0 0 24 24' width='14' height='14' fill='none' stroke='currentColor' strokeWidth='2.4' strokeLinecap='round' strokeLinejoin='round'>
                            <path d='M12 4v11' />
                            <path d='M7 11l5 5 5-5' />
                            <path d='M5 20h14' />
                        </svg>
                        Load bot
                    </button>
                </div>
                );
            })}
            {msg && <p className='dt-note'>{msg}</p>}
        </div>
    );
};

export default FreeBots;
