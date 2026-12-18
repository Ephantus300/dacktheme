import './tools.scss';
import './theme.scss';.
const ComingSoon = ({ title, text }: { title: string; text: string }) => (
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
