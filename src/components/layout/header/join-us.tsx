import { useState } from 'react';
import './join-us.scss';

const LINKS = [
    { key: 'wa', name: 'WhatsApp', sub: 'Join our channel', url: 'https://whatsapp.com/channel/0029Vb8XFHXK5cDKnplD9R1L' },
    { key: 'tg', name: 'Telegram', sub: 'Join our channel', url: 'https://t.me/dacktheme' },
    { key: 'tt', name: 'TikTok', sub: 'Follow @wanjo300', url: 'https://www.tiktok.com/@wanjo300' },
];

const Icon = ({ k }: { k: string }) => {
    if (k === 'wa')
        return (
            <svg viewBox='0 0 24 24' width='18' height='18' fill='none' stroke='#fff' strokeWidth='1.9' strokeLinecap='round' strokeLinejoin='round'>
                <path d='M4 20l1.2-4.1A8 8 0 1 1 8.3 19z' />
                <path d='M9.2 8.6c.3 2.6 2.4 4.9 5.2 5.9l1.2-1.3-1.8-1-.9.7c-.9-.4-1.7-1.2-2.1-2.1l.7-.9-1-1.8z' fill='#fff' stroke='none' />
            </svg>
        );
    if (k === 'tg')
        return (
            <svg viewBox='0 0 24 24' width='18' height='18' fill='#fff'>
                <path d='M20.6 4.2L3.4 10.9c-.9.3-.9 1 0 1.3l4.4 1.4 1.7 5.2c.2.6.4.7.9.4l2.4-2 4.4 3.2c.8.4 1.4.2 1.6-.8l2.9-13.6c.3-1.2-.4-1.7-1.1-1.4zM9 13.4l8.2-5.1c.4-.2.7-.1.4.2l-6.7 6-.3 3z' />
            </svg>
        );
    return (
        <svg viewBox='0 0 24 24' width='18' height='18' fill='none' stroke='#fff' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round'>
            <path d='M14 4v10.2a3.6 3.6 0 1 1-3.6-3.6' />
            <path d='M14 4c.3 2.3 1.9 3.9 4.2 4.1' />
        </svg>
    );
};

const JoinUs = () => {
    const [open, setOpen] = useState(false);
    return (
        <>
            <div
                role='button'
                tabIndex={0}
                aria-label='Join our community'
                className='dtj__btn'
                onClick={() => setOpen(o => !o)}
            >
                <svg viewBox='0 0 24 24' width='15' height='15' fill='none' stroke='#fff' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                    <circle cx='9' cy='8' r='3.2' />
                    <path d='M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5' />
                    <path d='M17 6v6M14 9h6' />
                </svg>
            </div>
            {open && (
                <>
                    <div className='dtj__back' onClick={() => setOpen(false)} />
                    <div className='dtj__card' role='dialog' aria-label='Join us'>
                        <div className='dtj__title'>Join DackTheme</div>
                        {LINKS.map(l => (
                            <a
                                key={l.key}
                                className='dtj__row'
                                href={l.url}
                                target='_blank'
                                rel='noopener noreferrer'
                                onClick={() => setOpen(false)}
                            >
                                <span className={`dtj__ic dtj__ic--${l.key}`}>
                                    <Icon k={l.key} />
                                </span>
                                <span className='dtj__tx'>
                                    <b>{l.name}</b>
                                    <i>{l.sub}</i>
                                </span>
                                <span className='dtj__go'>&rsaquo;</span>
                            </a>
                        ))}
                    </div>
                </>
            )}
        </>
    );
};

export default JoinUs;
