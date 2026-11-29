// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import {AccessibilityInfo, Animated, DeviceEventEmitter, Text} from 'react-native';

import {fetchThreadBridgeStatus} from '@actions/remote/thread';
import {Events} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {observeThreadById} from '@queries/servers/thread';
import {getUserById} from '@queries/servers/user';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {
    buildStatusView,
    getThreadStatuses,
    subscribeThreadStatus,
    type BridgeStatus,
    type StatusItem,
    type TypingEntry,
} from '@utils/thread_status';
import {typography} from '@utils/typography';

import type {WithDatabaseArgs} from '@typings/database/database';
import type ThreadModel from '@typings/database/models/servers/thread';

export const ROTATE_MS = 5000;
const FADE_MS = 300;
const TICK_MS = 1000;
const HUMAN_TYPING_LINGER_MS = 3000;

type Props = WithDatabaseArgs & {
    channelId: string;
    rootId: string;
    thread?: ThreadModel;
    rotateMs?: number;
};

type TypingMsg = {channelId: string; rootId?: string; parentId?: string; userId: string; username: string; now: number};

const getStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    text: {
        textAlign: 'center',
        color: changeOpacity(theme.sidebarHeaderTextColor, 0.72),
        ...typography('Body', 25),
    },
    attention: {
        textAlign: 'center',
        color: '#F5A623',
        ...typography('Body', 25, 'SemiBold'),
    },
    muted: {
        textAlign: 'center',
        color: changeOpacity(theme.sidebarHeaderTextColor, 0.5),
        ...typography('Body', 25),
    },
}));

function minutes(ms: number) {
    return Math.max(0, Math.floor(ms / 60_000));
}

function formatAgo(intl: IntlShape, at: number, now: number) {
    const diff = now - at;
    if (diff < 60_000) {
        return intl.formatMessage({id: 'mobile.thread_status.just_now', defaultMessage: 'just now'});
    }
    if (diff < 3_600_000) {
        return intl.formatMessage({id: 'mobile.thread_status.minutes_ago', defaultMessage: '{count} min ago'}, {count: minutes(diff)});
    }
    if (diff < 24 * 3_600_000) {
        return intl.formatMessage({id: 'mobile.thread_status.hours_ago', defaultMessage: '{count} h ago'}, {count: Math.floor(diff / 3_600_000)});
    }
    return intl.formatDate(at, {month: 'short', day: 'numeric'});
}

function formatDuration(intl: IntlShape, ms: number) {
    const m = minutes(ms);
    return m < 1 ? intl.formatMessage({id: 'mobile.thread_status.under_minute', defaultMessage: '<1 min'}) : intl.formatMessage({id: 'mobile.thread_status.duration_min', defaultMessage: '{count} min'}, {count: m});
}

export function describeStatusItem(intl: IntlShape, item: StatusItem, now: number): string {
    switch (item.kind) {
        case 'human_typing':
            return item.names.length === 1 ? intl.formatMessage({id: 'msg_typing.isTyping', defaultMessage: '{user} is typing...'}, {user: item.names[0]}) : intl.formatMessage({id: 'msg_typing.areTyping', defaultMessage: '{users} and {last} are typing...'}, {users: item.names.slice(0, -1).join(', '), last: item.names[item.names.length - 1]});
        case 'bot_typing':
            return intl.formatMessage({id: 'msg_typing.isTyping', defaultMessage: '{user} is typing...'}, {user: item.name});
        case 'waiting':
            return intl.formatMessage({id: 'mobile.thread_status.waiting', defaultMessage: '❓ {bot} is waiting for your answer'}, {bot: item.botName});
        case 'running': {
            const base = intl.formatMessage({id: 'mobile.thread_status.running', defaultMessage: '⚙ Running · {duration}'}, {duration: formatDuration(intl, now - item.startedAt)});
            if (item.silentMs) {
                return `${base} · ${intl.formatMessage({id: 'mobile.thread_status.no_response', defaultMessage: 'no response for {duration}'}, {duration: formatDuration(intl, item.silentMs)})}`;
            }
            return item.activity ? `${base} · ${item.activity}` : base;
        }
        case 'queued':
            return item.reason === 'same_thread' ? intl.formatMessage({id: 'mobile.thread_status.queued_same', defaultMessage: '⏳ {count} more waiting'}, {count: item.count}) : intl.formatMessage({id: 'mobile.thread_status.queued_slots', defaultMessage: '⏳ Queued · #{position}'}, {position: item.position});
        case 'steered':
            return intl.formatMessage({id: 'mobile.thread_status.steered', defaultMessage: '↪ Got your follow-up ({count})'}, {count: item.count});
        case 'last': {
            const ago = formatAgo(intl, item.at, now);
            if (item.state === 'failed') {
                return intl.formatMessage({id: 'mobile.thread_status.failed', defaultMessage: '⚠ Failed · {ago}'}, {ago});
            }
            if (item.state === 'cancelled') {
                return intl.formatMessage({id: 'mobile.thread_status.cancelled', defaultMessage: '⏹ Cancelled · {ago}'}, {ago});
            }
            return intl.formatMessage({id: 'mobile.thread_status.replied', defaultMessage: '✓ Replied · {ago}'}, {ago});
        }
        case 'summary':
        default:
            return intl.formatMessage({id: 'mobile.thread_status.summary', defaultMessage: '{count, plural, one {# reply} other {# replies}} · {ago}'}, {count: item.replyCount, ago: formatAgo(intl, item.lastReplyAt, now)});
    }
}

function upsertTyping(list: TypingEntry[], entry: TypingEntry) {
    return [...list.filter((t) => t.userId !== entry.userId), entry];
}

// Bots keep their last typing time: it tells whether a running bot is still alive.
function dropHumanTyping(list: TypingEntry[], userId: string) {
    return list.filter((t) => t.isBot || t.userId !== userId);
}

const nextIndex = (i: number) => i + 1;

function fadeToNext(opacity: Animated.Value, advance: () => void) {
    Animated.timing(opacity, {toValue: 0, duration: FADE_MS, useNativeDriver: true}).start(() => {
        advance();
        Animated.timing(opacity, {toValue: 1, duration: FADE_MS, useNativeDriver: true}).start();
    });
}

function ThreadStatusLine({channelId, rootId, thread, database, rotateMs = ROTATE_MS}: Props) {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getStyles(theme);
    const serverUrl = useServerUrl();
    const [statuses, setStatuses] = useState<BridgeStatus[]>(() => getThreadStatuses(serverUrl, rootId));
    const [typing, setTyping] = useState<TypingEntry[]>([]);
    const [now, setNow] = useState(Date.now());
    const [index, setIndex] = useState(0);
    const opacity = useRef(new Animated.Value(1)).current;
    const reduceMotion = useRef(false);
    const botIds = useRef(new Map<string, boolean>());

    useEffect(() => {
        AccessibilityInfo.isReduceMotionEnabled?.().then((v) => {
            reduceMotion.current = Boolean(v);
        }).catch(() => undefined);
    }, []);

    useEffect(() => {
        setStatuses(getThreadStatuses(serverUrl, rootId));
        fetchThreadBridgeStatus(serverUrl, rootId);
        return subscribeThreadStatus((url, threadId) => {
            if (url === serverUrl && threadId === rootId) {
                setStatuses(getThreadStatuses(serverUrl, rootId));
            }
        });
    }, [serverUrl, rootId]);

    const isBot = useCallback(async (userId: string) => {
        if (!botIds.current.has(userId)) {
            const user = await getUserById(database, userId);
            botIds.current.set(userId, Boolean(user?.isBot));
        }
        return botIds.current.get(userId) || false;
    }, [database]);

    useEffect(() => {
        setTyping([]);
        const matches = (msg: TypingMsg) => msg.channelId === channelId && (msg.parentId || msg.rootId || '') === rootId;
        const start = DeviceEventEmitter.addListener(Events.USER_TYPING, async (msg: TypingMsg) => {
            if (!matches(msg)) {
                return;
            }
            const entry = {userId: msg.userId, username: msg.username, at: Date.now(), isBot: await isBot(msg.userId)};
            setTyping((list) => upsertTyping(list, entry));
        });
        const stop = DeviceEventEmitter.addListener(Events.USER_STOP_TYPING, (msg: TypingMsg) => {
            if (!matches(msg)) {
                return;
            }
            const removeHuman = (list: TypingEntry[]) => dropHumanTyping(list, msg.userId);
            setTimeout(() => setTyping(removeHuman), HUMAN_TYPING_LINGER_MS);
        });
        return () => {
            start.remove();
            stop.remove();
        };
    }, [channelId, rootId, isBot]);

    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), TICK_MS);
        return () => clearInterval(t);
    }, []);

    const view = useMemo(() => buildStatusView({
        statuses,
        typing,
        replyCount: thread?.replyCount || 0,
        lastReplyAt: thread?.lastReplyAt || 0,
        now,
    }), [statuses, typing, thread?.replyCount, thread?.lastReplyAt, now]);

    const kinds = view.items.map((i) => i.kind).join(',');
    useEffect(() => {
        setIndex(0);
        if (view.pinned || view.items.length < 2) {
            return undefined;
        }
        const advance = () => setIndex(nextIndex);
        const t = setInterval(() => {
            if (reduceMotion.current) {
                advance();
                return;
            }
            fadeToNext(opacity, advance);
        }, rotateMs);
        return () => clearInterval(t);

    // Restart the rotation only when the set of items changes, not on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kinds, view.pinned, rotateMs]);

    if (!view.items.length) {
        return null;
    }
    const item = view.items[index % view.items.length];
    let style = styles.text;
    if (view.tone === 'attention') {
        style = styles.attention;
    } else if (view.tone === 'muted') {
        style = styles.muted;
    }
    return (
        <Animated.View style={{opacity}}>
            <Text
                numberOfLines={1}
                ellipsizeMode='tail'
                style={style}
                testID={`thread.status.${item.kind}`}
            >
                {describeStatusItem(intl, item, now)}
            </Text>
        </Animated.View>
    );
}

const enhanced = withObservables(['rootId'], ({database, rootId}: Props) => ({
    thread: observeThreadById(database, rootId),
}));

export default withDatabase(enhanced(ThreadStatusLine));
