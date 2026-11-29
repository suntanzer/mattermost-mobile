// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {switchToThread} from '@actions/local/thread';
import {fetchPostById} from '@actions/remote/post';
import {DeepLink} from '@constants';
import DatabaseManager from '@database/manager';
import {getMyChannel} from '@queries/servers/channel';
import {getPostById} from '@queries/servers/post';
import {getCurrentTeam} from '@queries/servers/team';
import {getIsCRTEnabled, getThreadById} from '@queries/servers/thread';
import {logDebug} from '@utils/log';
import {displayPermalink} from '@utils/permalink';

import type TeamModel from '@typings/database/models/servers/team';

export const showPermalink = async (serverUrl: string, teamName: string, postId: string, openAsPermalink = true) => {
    try {
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);

        let name = teamName;
        let team: TeamModel | undefined;
        if (!name || name === DeepLink.Redirect) {
            team = await getCurrentTeam(database);
            if (team) {
                name = team.name;
            }
        }

        await displayPermalink(name, postId, openAsPermalink);

        return {};
    } catch (error) {
        return {error};
    }
};

// A link to a thread root that has replies is a link to the thread: open the
// thread itself (it starts at the newest message) instead of the permalink
// modal, which shows the root in channel context. Replies, plain channel posts,
// channels the user has not joined and any lookup failure keep the modal.
export const resolveThreadLink = async (serverUrl: string, postId: string): Promise<string | undefined> => {
    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
    if (!await getIsCRTEnabled(database)) {
        return undefined;
    }

    const local = await getPostById(database, postId);
    if (local?.rootId) {
        return undefined;
    }
    let channelId = local?.channelId;
    let hasReplies = Boolean((await getThreadById(database, postId))?.replyCount);
    if (!local || !hasReplies) {
        const {post} = await fetchPostById(serverUrl, postId);
        if (!post || post.root_id || post.delete_at) {
            return undefined;
        }
        channelId = post.channel_id;
        hasReplies = (post.reply_count || 0) > 0;
    }
    if (!hasReplies || !channelId || !await getMyChannel(database, channelId)) {
        return undefined;
    }
    return postId;
};

export const openPermalinkOrThread = async (serverUrl: string, teamName: string, postId: string) => {
    try {
        const threadId = await resolveThreadLink(serverUrl, postId);
        if (threadId) {
            const result = await switchToThread(serverUrl, threadId, true);
            if (!result?.error) {
                return {thread: true};
            }
        }
    } catch (error) {
        logDebug('openPermalinkOrThread falling back to permalink', error);
    }
    return showPermalink(serverUrl, teamName, postId);
};
