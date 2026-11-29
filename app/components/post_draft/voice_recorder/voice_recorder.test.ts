// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {voiceRecordingPath} from './index';

jest.mock('react-native-audio-recorder-player', () => jest.fn().mockImplementation(() => ({})));

describe('voiceRecordingPath', () => {
    it('uses an absolute cache path on Android so the upload keeps the voice_*.m4a name', () => {
        expect(voiceRecordingPath('voice_1.m4a', 'android', 'file:///data/user/0/com.mattermost.custom/cache/')).
            toBe('/data/user/0/com.mattermost.custom/cache/voice_1.m4a');
        expect(voiceRecordingPath('voice_1.m4a', 'android', '/data/cache')).toBe('/data/cache/voice_1.m4a');
    });

    it('passes the bare name on iOS, which resolves it inside the caches directory', () => {
        expect(voiceRecordingPath('voice_1.m4a', 'ios', 'file:///var/caches/')).toBe('voice_1.m4a');
    });
});
