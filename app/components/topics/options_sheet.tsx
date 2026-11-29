// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback} from 'react';
import {type ListRenderItemInfo, View} from 'react-native';
import {FlatList} from 'react-native-gesture-handler';

import OptionItem, {ITEM_HEIGHT} from '@components/option_item';
import {useTheme} from '@context/theme';
import {useBottomSheetListsFix} from '@hooks/bottom_sheet_lists_fix';
import {useIsTablet} from '@hooks/device';
import BottomSheetContent from '@screens/bottom_sheet/content';
import {bottomSheet, dismissBottomSheet} from '@screens/navigation';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';

export type SheetOption = {value: string; label: string; selected?: boolean};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    divider: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        height: 1,
    },
}));

type Props = {
    title: string;
    options: SheetOption[];
    onSelect: (value: string) => void;
    testID: string;
};

export function OptionsSheet({title, options, onSelect, testID}: Props) {
    const theme = useTheme();
    const styles = getStyleSheet(theme);
    const isTablet = useIsTablet();
    const {enabled, panResponder} = useBottomSheetListsFix();

    const renderItem = useCallback(({item}: ListRenderItemInfo<SheetOption>) => (
        <OptionItem
            label={item.label}
            type='select'
            selected={Boolean(item.selected)}
            action={() => {
                dismissBottomSheet();
                onSelect(item.value);
            }}
            testID={`${testID}.${item.value || 'all'}`}
        />
    ), [onSelect, testID]);
    const separator = useCallback(() => <View style={styles.divider}/>, [styles]);

    return (
        <BottomSheetContent
            showButton={false}
            showTitle={!isTablet}
            testID={testID}
            title={title}
        >
            <View>
                <FlatList
                    data={options}
                    renderItem={renderItem}
                    keyExtractor={(o) => o.value || '*'}
                    ItemSeparatorComponent={separator}
                    scrollEnabled={enabled}
                    {...panResponder.panHandlers}
                />
            </View>
        </BottomSheetContent>
    );
}

// Open the sheet; height fits the options, capped at about two thirds of the screen.
export function showOptionsSheet(theme: Theme, props: Props) {
    const height = (Math.min(props.options.length, 9) * (ITEM_HEIGHT + 1)) + 120;
    bottomSheet({
        closeButtonId: `${props.testID}.close`,
        renderContent: () => <OptionsSheet {...props}/>,
        snapPoints: [1, height],
        theme,
        title: props.title,
    });
}
