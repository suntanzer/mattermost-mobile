// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useMemo} from 'react';
import {useIntl} from 'react-intl';
import {Keyboard, View} from 'react-native';

import NavigationHeader from '@components/navigation_header';
import OtherMentionsBadge from '@components/other_mentions_badge';
import RoundedHeaderContext from '@components/rounded_header_context';
import {Screens} from '@constants';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {useIsTablet} from '@hooks/device';
import {useDefaultHeaderHeight} from '@hooks/header';
import {popTopScreen} from '@screens/navigation';

import type {AvailableScreens} from '@typings/screens/navigation';

const GlobalThreadsNavigationHeader = ({componentId}: {componentId?: AvailableScreens}) => {
    const intl = useIntl();
    const isTablet = useIsTablet();
    const defaultHeight = useDefaultHeaderHeight();
    const onBackPress = useCallback(() => {
        Keyboard.dismiss();
        popTopScreen(componentId);
    }, [componentId]);
    useAndroidHardwareBackHandler(componentId, onBackPress);
    const leftComponent = useMemo(() => (isTablet ? undefined : <OtherMentionsBadge channelId={Screens.GLOBAL_THREADS}/>), [isTablet]);
    return (
        <>
            <NavigationHeader
                showBackButton={!isTablet}
                isLargeTitle={false}
                onBackPress={onBackPress}
                title={intl.formatMessage({id: 'threads', defaultMessage: 'Threads'})}
                leftComponent={leftComponent}
            />
            <View style={{top: defaultHeight}}>
                <RoundedHeaderContext/>
            </View>
        </>
    );
};

export default React.memo(GlobalThreadsNavigationHeader);
