// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {firstValueFrom} from 'rxjs';

import {setChannelViewMode} from '@actions/local/systems';
import TestHelper from '@test/test_helper';
import {isDingTalkChannelName} from '@utils/channel';

import {defaultChannelViewMode, observeChannelViewModeForChannel} from './channel';
import {observeChannelViewMode} from './system';

import type {Database} from '@nozbe/watermelondb';

const serverUrl = 'https://view-mode.test.com';
let database: Database;

beforeAll(async () => {
    const server = await TestHelper.setupServerDatabase(serverUrl);
    database = server.database;
    await server.operator.handleChannel({channels: [
        TestHelper.fakeChannel({id: 'dtchan', name: 'dt-9b783aa02bee', display_name: 'SMG All', type: 'P', team_id: 'team1'}),
        TestHelper.fakeChannel({id: 'opschan', name: 'ops', display_name: 'Ops', type: 'O', team_id: 'team1'}),
    ],
    prepareRecordsOnly: false});
});

describe('channel view mode', () => {
    it('defaults to the chat view for direct and group messages, cards for channels', () => {
        expect(defaultChannelViewMode('D')).toBe('messages');
        expect(defaultChannelViewMode('G')).toBe('messages');
        expect(defaultChannelViewMode('O')).toBe('cards');
        expect(defaultChannelViewMode('P')).toBe('cards');
        expect(defaultChannelViewMode(undefined)).toBe('cards');
    });

    it('uses the stored choice over the default, both ways', async () => {
        expect(await firstValueFrom(observeChannelViewMode(database, 'dm1', 'messages'))).toBe('messages');
        await setChannelViewMode(serverUrl, 'dm1', 'cards');
        await setChannelViewMode(serverUrl, 'ch1', 'messages');
        expect(await firstValueFrom(observeChannelViewMode(database, 'dm1', 'messages'))).toBe('cards');
        expect(await firstValueFrom(observeChannelViewMode(database, 'ch1', 'cards'))).toBe('messages');
        expect(await firstValueFrom(observeChannelViewMode(database, 'other', 'cards'))).toBe('cards');
    });
});

describe('DingTalk chats', () => {
    it('are recognised by the dt- channel name', () => {
        expect(isDingTalkChannelName('dt-9b783aa02bee')).toBe(true);
        expect(isDingTalkChannelName('ops')).toBe(false);
        expect(isDingTalkChannelName(undefined)).toBe(false);
    });

    it('always use the chat view, whatever was stored', async () => {
        await setChannelViewMode(serverUrl, 'dtchan', 'cards');
        await setChannelViewMode(serverUrl, 'opschan', 'cards');
        expect(await firstValueFrom(observeChannelViewModeForChannel(database, 'dtchan'))).toBe('messages');
        expect(await firstValueFrom(observeChannelViewModeForChannel(database, 'opschan'))).toBe('cards');
    });
});
