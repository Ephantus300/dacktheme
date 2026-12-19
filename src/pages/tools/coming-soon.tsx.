import './tools.scss';
import './theme.scss';
import LvBot from './lv-bot';
import ManualTrading from './trade-panel';

const ComingSoon = ({ title, text }: { title: string; text: string }) =>
    title === 'Manual Trading' ? (
        <ManualTrading />
    ) : title === 'Auto Trades' ? (
        <LvBot />
    ) : (
        <div className='dt-tool'>
            <h2>{title}</h2>
            <p>{text}</p>
            <div className='dt-panel'>
                <b>Coming soon</b>
                <p>This tool places trades, so it is being built and tested on a demo account before it is switched on.</p>
            </div>
        </div>
    );

export default ComingSoon;
