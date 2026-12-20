import { useEffect, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useStore } from '@/hooks/useStore';
import { LV_BOT_XML } from './free-bots-data';
import './tools.scss';

type TBot = { name: string; file: string; description?: string; xml?: string };

const BUILTIN: TBot[] = [
    {
        name: 'LV Bot',
        file: 'lv-bot',
        xml: LV_BOT_XML,
        description:
            'Entry-digit martingale bot. Waits for your entry digit, then trades Over 1, then Over 3 after a loss, then Under 6 after two losses. Change the market in Trade parameters and every setting in the first block.',
    },
];

const FreeBots = ({ handleTabChange }: { handleTabChange: (tab: number) => void }) => {
    const { load_modal } = useStore();
    const [bots, setBots] = useState<TBot[]>([]);
    const [msg, setMsg] = useState('');

    useEffect(() => {
        fetch('/bots/index.json')
            .then(r => r.json())
            .then((list: TBot[]) => setBots([...BUILTIN, ...(Array.isArray(list) ? list.filter(b => !BUILTIN.some(x => x.file === b.file)) : [])]))
            .catch(() => setBots(BUILTIN));
    }, []);

    const openBot = async (bot: TBot) => {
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

    return (
        <div className='dt-tool'>
            <h2>Free Bots</h2>
            <p>Ready-made bots. Tap Open to load one into Bot Builder, then test it on a demo account first.</p>
            {bots.length === 0 && <div className='dt-panel'>No bots have been added yet.</div>}
            {bots.map(b => (
                <div className='dt-bot' key={b.file}>
                    <div><b>{b.name}</b><p>{b.description}</p></div>
                    <button type='button' className='dt-btn' onClick={() => openBot(b)}>Open</button>
                </div>
            ))}
            {msg && <p className='dt-note'>{msg}</p>}
        </div>
    );
};

export default FreeBots;
