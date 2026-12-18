import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { generateOAuthURL } from '@/components/shared/utils/config/config';
import { DBOT_TABS } from '@/constants/bot-contents';
import { useStore } from '@/hooks/useStore';
import accountIcon from './card-account.png';
import laptopIcon from './card-laptop.png';
import heroRobot from './hero-robot-1.jpg';

const BRAND_NAME = 'DackTheme';

type TOnboardCard = {
    tag: string;
    title: string;
    text: string;
    icon: string;
    action: 'arrow' | 'login';
    onClick: () => void;
    dark?: boolean;
};

const OnboardCard = ({ tag, title, text, icon, action, onClick, dark }: TOnboardCard) => (
    <button type='button' className={dark ? 'dt-card dt-card--dark' : 'dt-card'} onClick={onClick}>
        <img className='dt-card__icon' src={icon} alt='' aria-hidden='true' />
        <span className='dt-card__body'>
            <span className='dt-card__tag'>{tag}</span>
            <span className='dt-card__title'>{title}</span>
            <span className='dt-card__text'>{text}</span>
        </span>
        <span className='dt-card__action' aria-hidden='true'>
            {action === 'arrow' ? (
                <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.4'>
                    <path d='M5 12h14M13 6l6 6-6 6' strokeLinecap='round' strokeLinejoin='round' />
                </svg>
            ) : (
                <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.4'>
                    <path d='M9 4H5v16h4M11 12h9M16 8l4 4-4 4' strokeLinecap='round' strokeLinejoin='round' />
                </svg>
            )}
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
        <section className='dt-home' aria-label={`Welcome to ${BRAND_NAME}`}>
            <div className='dt-stage'>
                <img className='dt-hero' src={heroRobot} alt='Friendly trading robot at a laptop with live charts' />
                <div className='dt-stage__cards'>
                    {!client.is_logged_in && (
                        <>
                            <OnboardCard
                                tag='01 / GET STARTED'
                                title='Are you new to Deriv?'
                                text='Start by creating your Deriv account. Our Academy will help you learn more about Deriv, its markets, and how trading works.'
                                icon={laptopIcon}
                                action='arrow'
                                onClick={() => goToDeriv('registration')}
                            />
                            <OnboardCard
                                dark
                                tag='02 / WELCOME BACK'
                                title='Already have an account?'
                                text={`Log in securely with Deriv to access your account and continue in ${BRAND_NAME}.`}
                                icon={accountIcon}
                                action='login'
                                onClick={() => goToDeriv()}
                            />
                        </>
                    )}
                    <div className='dt-academy'>
                        <h3 className='dt-academy__title'>New to trading? Start with the Academy.</h3>
                        <p className='dt-academy__text'>
                            Deriv basics, every contract type, digit probability, risk management and bots — explained
                            plainly.
                        </p>
                        <button
                            type='button'
                            className='dt-academy__button'
                            onClick={() => handleTabChange(DBOT_TABS.TUTORIAL)}
                        >
                            Open the Academy <span aria-hidden='true'>→</span>
                        </button>
                    </div>
                </div>
            </div>

            <div className='dt-explore'>
                <h2 className='dt-title'>Explore {BRAND_NAME}</h2>
                {showRisk && (
                    <div className='dt-risk-box' role='note' id='dt-risk-note'>
                        Trading Deriv products carries a high risk of losing money. Bots do not guarantee profit. Only
                        trade money you can afford to lose.
                    </div>
                )}
                <button
                    type='button'
                    className='dt-risk'
                    aria-expanded={showRisk}
                    aria-controls='dt-risk-note'
                    onClick={() => setShowRisk(!showRisk)}
                >
                    <svg width='18' height='18' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
                        <path d='M12 2 1 21h22L12 2zm1 15h-2v2h2v-2zm0-7h-2v5h2v-5z' />
                    </svg>
                    Risk Disclaimer
                </button>
            </div>
        </section>
    );
});

export default Welcome;
