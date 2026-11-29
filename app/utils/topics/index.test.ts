// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {describeAssignment, getActiveTopic, setActiveTopic, subscribeActiveTopic, subtopicsFor, summarizeTopics, threadsForTopic, type TopicAssignment, type TopicNode} from './index';

const tree: TopicNode[] = [
    {name: 'SMG管理', children: ['Yim审批', '极兔管理', '其他']},
    {name: '服务器运维', children: ['axivps', 'littleli']},
    {name: '测试闲聊', children: []},
];
const assignments: Record<string, TopicAssignment> = {
    a: {primary: 'SMG管理/Yim审批'},
    b: {primary: 'SMG管理/Yim审批', extra: ['服务器运维/littleli']},
    c: {primary: '服务器运维/axivps', extra: ['服务器运维/littleli']},
    d: {primary: '测试闲聊'},
    e: {primary: '已删除的主题'},
};
const catalog = {
    a: {thread_id: 'a', title: 'A', last_reply_at: 100},
    b: {thread_id: 'b', title: 'B', last_reply_at: 300},
    c: {thread_id: 'c', title: 'C', last_reply_at: 200},
};

describe('thread topics', () => {
    it('counts primary and extra topics once per top-level topic', () => {
        const s = summarizeTopics(tree, assignments, new Set(['b']));
        expect(s.map((x) => [x.name, x.count, x.unread])).toEqual([['SMG管理', 2, 1], ['服务器运维', 2, 1], ['测试闲聊', 1, 0]]);
        expect(subtopicsFor(s[0])).toEqual([{name: 'Yim审批', count: 2}]);
        expect(subtopicsFor(s[2])).toEqual([]);
    });

    it('lists threads newest first, filters by subtopic and marks related ones', () => {
        expect(threadsForTopic('服务器运维', '', assignments, catalog).map((t) => [t.thread_id, t.related])).toEqual([['b', true], ['c', false]]);
        expect(threadsForTopic('服务器运维', 'axivps', assignments, catalog).map((t) => t.thread_id)).toEqual(['c']);
        expect(threadsForTopic('SMG管理', '', assignments, catalog).map((t) => t.thread_id)).toEqual(['b', 'a']);
    });

    it('describes an assignment and tracks the active topic', () => {
        expect(describeAssignment({primary: 'SMG管理/Yim审批'})).toBe('SMG管理 · Yim审批');
        expect(describeAssignment(undefined)).toBe('');
        const listener = jest.fn();
        const unsubscribe = subscribeActiveTopic(listener);
        setActiveTopic({serverUrl: 's', top: 'SMG管理', sub: ''});
        setActiveTopic({serverUrl: 's', top: 'SMG管理', sub: ''});
        expect(listener).toHaveBeenCalledTimes(1);
        expect(getActiveTopic()?.top).toBe('SMG管理');
        setActiveTopic(null);
        unsubscribe();
    });
});
