// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {of as of$, combineLatest, type ObservedValueOf} from 'rxjs';
import {switchMap, distinctUntilChanged} from 'rxjs/operators';

import {Permissions, Preferences, Screens} from '@constants';
import {DEFAULT_LOCALE} from '@i18n';
import {queryFilesForPost} from '@queries/servers/file';
import {observePost, observePostAuthor, queryPostsBetween, observeIsPostPriorityEnabled} from '@queries/servers/post';
import {queryReactionsForPost} from '@queries/servers/reaction';
import {observeCanManageChannelMembers, observePermissionForPost} from '@queries/servers/role';
import {observeThreadById} from '@queries/servers/thread';
import {isBoRPost} from '@utils/bor';
import {areConsecutivePosts, isPostEphemeral} from '@utils/post';

import {observePostTextData} from './body/message/observables';
import {getPostHeaderObservables} from './header/observables';

import type {Database} from '@nozbe/watermelondb';
import type {WithDatabaseArgs} from '@typings/database/database';
import type PostModel from '@typings/database/models/servers/post';
import type PostsInThreadModel from '@typings/database/models/servers/posts_in_thread';
import type UserModel from '@typings/database/models/servers/user';

export type PostObservationProps = WithDatabaseArgs & {
    currentUser?: UserModel;
    isCRTEnabled?: boolean;
    nextPost: PostModel | undefined;
    post: PostModel;
    previousPost: PostModel | undefined;
    location: string;
}

function observeShouldHighlightReplyBar(database: Database, currentUser: UserModel, post: PostModel, postsInThread: PostsInThreadModel) {
    const myPostsCount = queryPostsBetween(database, postsInThread.earliest, postsInThread.latest, null, currentUser.id, '', post.rootId || post.id).observeCount();
    const root = observePost(database, post.rootId);

    return combineLatest([myPostsCount, root]).pipe(
        switchMap(([mpc, r]) => {
            const threadRepliedToByCurrentUser = mpc > 0;
            let threadCreatedByCurrentUser = false;
            if (r?.userId === currentUser.id) {
                threadCreatedByCurrentUser = true;
            }
            let commentsNotifyLevel = Preferences.COMMENTS_NEVER;
            if (currentUser.notifyProps?.comments) {
                commentsNotifyLevel = currentUser.notifyProps.comments;
            }

            const notCurrentUser = post.userId !== currentUser.id || Boolean(post.props?.from_webhook);
            if (notCurrentUser) {
                if (commentsNotifyLevel === Preferences.COMMENTS_ANY && (threadCreatedByCurrentUser || threadRepliedToByCurrentUser)) {
                    return of$(true);
                } else if (commentsNotifyLevel === Preferences.COMMENTS_ROOT && threadCreatedByCurrentUser) {
                    return of$(true);
                }
            }

            return of$(false);
        }),
    );
}

function observeHasReplies(database: Database, post: PostModel) {
    if (!post.rootId) {
        return post.postsInThread.observe().pipe(switchMap((c) => of$(c.length > 0)));
    }

    return observePost(database, post.rootId).pipe(switchMap((r) => {
        if (r) {
            return r.postsInThread.observe().pipe(switchMap((c) => of$(c.length > 0)));
        }
        return of$(false);
    }));
}

function isFirstReply(post: PostModel, previousPost?: PostModel) {
    if (post.rootId) {
        if (previousPost) {
            return post.rootId !== previousPost.id && post.rootId !== previousPost.rootId;
        }
        return true;
    }
    return false;
}

function observeIsConsecutivePost(database: Database, post: PostModel, userLocale: string, previousPost?: PostModel) {
    if (isBoRPost(post)) {
        return of$(false);
    }
    if (!post ||!previousPost) {
        return of$(false);
    }

    const author = post.userId ? observePostAuthor(database, post) : of$(undefined);
    return author.pipe(
        switchMap((user) => of$(Boolean(!user?.isBot && areConsecutivePosts(post, previousPost, userLocale)))),
        distinctUntilChanged(),
    );
}

export const getPostObservables = ({currentUser, database, isCRTEnabled, post, previousPost, nextPost, location}: PostObservationProps) => {
    let isLastReply = of$(true);
    let isPostAddChannelMember = of$(false);
    const isOwner = currentUser?.id === post.userId;
    const canDelete = observePermissionForPost(database, post, currentUser, isOwner ? Permissions.DELETE_POST : Permissions.DELETE_OTHERS_POSTS, false);
    const isEphemeral = of$(isPostEphemeral(post));

    if (post.props?.add_channel_member && isPostEphemeral(post) && currentUser) {
        isPostAddChannelMember = observeCanManageChannelMembers(database, post.channelId, currentUser);
    }

    let highlightReplyBar = of$(false);
    if (!isCRTEnabled && location === Screens.CHANNEL) {
        highlightReplyBar = post.postsInThread.observe().pipe(
            switchMap((postsInThreads: PostsInThreadModel[]) => {
                if (postsInThreads.length && currentUser) {
                    return observeShouldHighlightReplyBar(database, currentUser, post, postsInThreads[0]);
                }
                return of$(false);
            }),
            distinctUntilChanged(),
        );
    }

    let differentThreadSequence = true;
    if (post.rootId) {
        differentThreadSequence = previousPost?.rootId ? previousPost?.rootId !== post.rootId : previousPost?.id !== post.rootId;
        isLastReply = of$(!(nextPost?.rootId === post.rootId));
    }

    const hasReplies = observeHasReplies(database, post);//Need to review and understand

    // Don't combine consecutive Burn on Read posts as we want each BoR post
    // to display its header to allow displaying the remaining time.
    const isConsecutivePost = observeIsConsecutivePost(database, post, currentUser?.locale || DEFAULT_LOCALE, previousPost);

    const hasFiles = queryFilesForPost(database, post.id).observeCount().pipe(
        switchMap((c) => of$(c > 0)),
        distinctUntilChanged(),
    );

    const hasReactions = queryReactionsForPost(database, post.id).observeCount().pipe(
        switchMap((c) => of$(c > 0)),
        distinctUntilChanged(),
    );

    return {
        canDelete,
        differentThreadSequence: of$(differentThreadSequence),

        // Resolve the row and its header together. A nested header observer
        // otherwise first renders null while the body is already visible,
        // then inserts the name/time row and shifts the inverted list.
        headerData: combineLatest(getPostHeaderObservables(database, post, differentThreadSequence)),
        textData: observePostTextData(database),
        hasFiles,
        hasReplies,
        highlightReplyBar,
        isConsecutivePost,
        isEphemeral,
        isFirstReply: of$(isFirstReply(post, previousPost)),
        isLastReply,
        isPostAddChannelMember,
        isPostPriorityEnabled: observeIsPostPriorityEnabled(database),
        post: post.observe(),
        thread: isCRTEnabled ? observeThreadById(database, post.id) : of$(undefined),
        hasReactions,
        isLastPost: of$(!nextPost),
    };
};

export type PostObservedData = {
    [K in keyof ReturnType<typeof getPostObservables>]: ObservedValueOf<ReturnType<typeof getPostObservables>[K]>;
};
