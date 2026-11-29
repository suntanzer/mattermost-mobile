// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Thread header text from the root post: an explicit topic line
// (`[Topic]`, `**📌 Topic**` or `**Topic**` followed by a blank line, or a
// leading `[Topic]`) becomes `📌 Topic`; otherwise the first message line.
// Returns '' when the message is empty so callers can apply their fallback.
export function getThreadTopic(message: string): string {
    const msg = message || '';
    const nlIdx = msg.indexOf('\n\n');
    if (nlIdx === -1) {
        const bm = msg.match(/^\[\s*(.+?)\s*\]/);
        if (bm) {
            return '📌 ' + bm[1];
        }
    } else {
        const topicLine = msg.substring(0, nlIdx);
        const m = topicLine.match(/^\[\s*(.+?)\s*\]$/) ||
                  topicLine.match(/^\*\*📌\s*(.+?)\*\*$/) ||
                  topicLine.match(/^\*\*\s*(.+?)\s*\*\*$/);
        if (m) {
            return '📌 ' + m[1];
        }
    }
    return msg.split('\n')[0];
}
