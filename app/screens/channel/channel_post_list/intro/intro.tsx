// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useMemo} from 'react';
import {Platform, StyleSheet, View} from 'react-native';

import {General} from '@constants';
import {useTheme} from '@context/theme';
import {isDefaultChannel} from '@utils/channel';

import DirectChannel from './direct_channel';
import PublicOrPrivateChannel from './public_or_private_channel';
import TownSquare from './townsquare';

import type ChannelModel from '@typings/database/models/servers/channel';
import type RoleModel from '@typings/database/models/servers/role';

type Props = {
    channel?: ChannelModel;
    roles: RoleModel[];
}

const PADDING_TOP = Platform.select({ios: 150, default: 100});

const styles = StyleSheet.create({
    container: {
        marginVertical: 12,
        paddingTop: PADDING_TOP,
        overflow: 'hidden',
    },
});

const Intro = ({channel, roles}: Props) => {
    const theme = useTheme();

    const element = useMemo(() => {
        if (!channel) {
            return null;
        }

        if (channel.type === General.OPEN_CHANNEL && isDefaultChannel(channel)) {
            return (
                <TownSquare
                    channelId={channel.id}
                    displayName={channel.displayName}
                    roles={roles}
                    theme={theme}
                />
            );
        }

        switch (channel.type) {
            case General.OPEN_CHANNEL:
            case General.PRIVATE_CHANNEL:
                return (
                    <PublicOrPrivateChannel
                        channel={channel}
                        roles={roles}
                        theme={theme}
                    />
                );
            default:
                return (
                    <DirectChannel
                        channel={channel}
                        theme={theme}
                    />
                );
        }
    }, [channel, roles, theme]);

    return (
        <View style={styles.container}>
            {element}
        </View>
    );
};

export default Intro;
