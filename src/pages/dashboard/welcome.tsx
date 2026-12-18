import { ReactNode, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { generateOAuthURL } from '@/components/shared';
import { useStore } from '@/hooks/useStore';
import { DBOT_TABS } from '@/constants/bot-contents';
const heroRobot = new URL('./hero-robot-1.jpg', import.meta.url).href;

type TCard = {
    tag: string;
    title: string;
    text: string;
    onClick: () => void;
    dark?: boolean;
    icon?: ReactNode;
};

const Card = ({ tag, title, text, onClick, dark, icon }: TCard) => (
    <button type='button' className={dark ? 'dt-card dt-card--dark' : 'dt-card'} onClick={onClick}>
        {icon && <span className='dt-card__illustration' aria-hidden='true'>{icon}</span>}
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
            <img className='dt-hero' src={heroRobot} alt='Trading robot with live charts' />
            {!client.is_logged_in && (
                <>
                    <Card
                        tag='01 / GET STARTED'
                        title='Are you new to Deriv?'
                        text='Start by creating your Deriv account. Our Academy will help you learn more about Deriv, its markets, and how trading works.'
                        icon={<span className='dt-laptop-icon' />}
                        onClick={() => goToDeriv('registration')}
                    />
                    <Card
                        dark
                        tag='02 / WELCOME BACK'
                        title='Already have an account?'
                        text='Log in securely with Deriv to access your account and continue in KitTraders.'
                        icon={<span className='dt-account-icon' />}
                        onClick={() => goToDeriv()}
                    />
                </>
            )}
            <div className='dt-academy'>
                <strong>New to trading? Start with the Academy.</strong>
                <span>Deriv basics, every contract type, digit probability, risk management and bots — explained plainly.</span>
                <button type='button' onClick={() => handleTabChange(DBOT_TABS.TUTORIAL)}>
                    Open the Academy <span aria-hidden='true'>→</span>
                </button>
            </div>
            <h2 className='dt-title'>Explore KitTraders</h2>
            <Card
                tag='BUILD'
                title='Bot Builder'
                text='Put together a strategy with drag-and-drop blocks.'
                onClick={() => handleTabChange(DBOT_TABS.BOT_BUILDER)}
            />
            <Card
                tag='ANALYSE'
                title='Charts'
                text='Watch live market prices before you trade.'
                onClick={() => handleTabChange(DBOT_TABS.CHART)}
            />
            <Card
                tag='LEARN'
                title='Tutorials'
                text='Guides to help you set up and run bots. Trading carries a risk of loss.'
                onClick={() => handleTabChange(DBOT_TABS.TUTORIAL)}
            />
            {showRisk && (
                <div className='dt-risk-box' role='note'>
                    Trading Deriv products carries a high risk of losing money. Bots do not guarantee profit. Only trade
                    money you can afford to lose.
                </div>
            )}
            <button type='button' className='dt-risk' onClick={() => setShowRisk(!showRisk)}>
                <span className='dt-risk__symbol' aria-hidden='true'>!</span> Risk Disclaimer
            </button>
        </div>
    );
});

export default Welcome;
