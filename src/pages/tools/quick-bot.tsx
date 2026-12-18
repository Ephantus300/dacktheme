import { useStore } from '@/hooks/useStore';
import './tools.scss';

const QuickBot = ({ handleTabChange }: { handleTabChange: (tab: number) => void }) => {
    const { quick_strategy } = useStore();
    const start = () => {
        handleTabChange(1);
        setTimeout(() => quick_strategy.setFormVisibility(true), 600);
    };
    return (
        <div className='dt-tool'>
            <h2>Quick Bot</h2>
            <p>Set up a bot in seconds: pick a market, trade type, stake and a strategy such as Martingale, D'Alembert or Oscar's Grind.</p>
            <div className='dt-panel'>
                <button type='button' className='dt-btn' onClick={start}>Open Quick Strategy</button>
            </div>
            <p className='dt-note'>Test on a demo account first. Martingale-style strategies can lose your balance quickly.</p>
        </div>
    );
};

export default QuickBot;
