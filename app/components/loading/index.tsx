// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useEffect, useState} from 'react';
import {ActivityIndicator, type StyleProp, View, type ViewStyle, Text, type TextStyle, type ColorValue} from 'react-native';

import {useTheme} from '@context/theme';

type LoadingProps = {
    containerStyle?: StyleProp<ViewStyle>;
    size?: number | 'small' | 'large';
    color?: ColorValue;
    themeColor?: keyof Theme;
    indicatorDelay?: number;
    footerText?: string;
    footerTextStyles?: TextStyle;
    testID?: string;
}

const Loading = ({
    containerStyle,
    size,
    color,
    themeColor,
    indicatorDelay = 0,
    footerText,
    footerTextStyles,
    testID,
}: LoadingProps) => {
    const theme = useTheme();
    const indicatorColor = themeColor ? theme[themeColor] : color;
    const [delayElapsed, setDelayElapsed] = useState(false);

    useEffect(() => {
        if (!indicatorDelay) {
            return undefined;
        }
        const timer = setTimeout(() => setDelayElapsed(true), indicatorDelay);
        return () => clearTimeout(timer);
    }, [indicatorDelay]);

    return (
        <View
            style={containerStyle}
            testID={testID}
        >
            {(!indicatorDelay || delayElapsed) &&
                <ActivityIndicator
                    color={indicatorColor}
                    size={size}
                    testID={testID && `${testID}.indicator`}
                />
            }
            {
                footerText &&
                <Text style={footerTextStyles}>{footerText}</Text>
            }
        </View>
    );
};

export default Loading;
