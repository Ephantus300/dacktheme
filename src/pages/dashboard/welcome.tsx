import { useState } from 'react';
import { useStore } from '@/hooks/useStore';
import { generateOAuthURL } from '@/components/shared';
import { DBOT_TABS } from '@/constants/bot-contents';
import { observer } from 'mobx-react-lite';
import banner1 from './dash-banner-1.jpg';
import banner2 from './dash-banner-2.jpg';
import banner3 from './dash-banner-3.jpg';
import imgBots from './explore-bots.png';
import imgBuilder from './explore-builder.png';
import imgCharts from './explore-charts.png';
import './explore.scss';

type TCard = { tag: string; title: string; text: string; onClick: () => void; dark?: boolean };

const Card = ({ tag, title, text, onClick, dark }: TCard) => (
    <button type='button' className={dark ? 'dt-card dt-card--dark' : 'dt-card'} onClick={onClick}>
        <span className='dt-card__body'>
            <small>{tag}</small>
            <strong>{title}</strong>
            <span className='dt-text'>{text}</span>
        </span>
        <span className='dt-arrow' aria-hidden='true'>
            →
        </span>
    </button>
);

const goToDeriv = async (prompt?: string) => {
    const url = await generateOAuthURL(prompt);
    if (url) window.location.assign(url);
};

const Welcome = observer(({ handleTabChange }: { handleTabChange: (tab: number) => void }) => {
    const { client } = useStore();
    const [showRisk, setShowRisk] = useState(false);

    return (
        <div className='dt-home'>
            <img src={banner1} alt='Welcome to DackTheme' style={{ width: '100%', display: 'block', borderRadius: 14 }} />
            <img src={banner2} alt='Welcome to DackTheme. Smarter trading, bigger opportunities.' style={{ width: '100%', display: 'block', borderRadius: 14 }} />
            {!client.is_logged_in && (
                <>
                    <Card
                        tag='01 / GET STARTED'
                        title='Are you new to Deriv?'
                        text='Start by creating your Deriv account. Our Academy will help you learn more about Deriv, its markets, and how trading works.'
                        onClick={() => goToDeriv('registration')}
                    />
                    <Card
                        dark
                        tag='02 / WELCOME BACK'
                        title='Already have an account?'
                        text='Log in securely with Deriv to access your account and continue in DackTheme.'
                        onClick={() => goToDeriv()}
                    />
                </>
            )}
            <h2 className='dt-title'>Explore DackTheme</h2>
            <div className='dt-explore'>
                <button type='button' onClick={() => handleTabChange(5)}>
                    <img src={imgBots} alt='' />
                    <strong>Free Bots</strong>
                    <span>Explore ready-to-load strategies</span>
                </button>
                <button type='button' onClick={() => handleTabChange(DBOT_TABS.BOT_BUILDER)}>
                    <img src={imgBuilder} alt='' />
                    <strong>Bot Builder</strong>
                    <span>Shape your own trading logic</span>
                </button>
                <button type='button' onClick={() => handleTabChange(DBOT_TABS.CHART)}>
                    <img src={imgCharts} alt='' />
                    <strong>Charts</strong>
                    <span>Follow live market prices</span>
                </button>
            </div>
            <img src={banner3} alt='Trade smarter, win bigger with DackTheme' style={{ width: '100%', display: 'block', borderRadius: 14, margin: '6px 0 4px' }} />
            {showRisk && (
                <div className='dt-risk-box' role='note'>
                    Trading Deriv products carries a high risk of losing money. Bots do not guarantee profit. Only
                    trade money you can afford to lose.
                </div>
            )}
            <button type='button' className='dt-risk' onClick={() => setShowRisk(!showRisk)}>
                ⚠ Risk Disclaimer
            </button>
        </div>
    );
});

export default Welcome;
