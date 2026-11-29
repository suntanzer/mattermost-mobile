// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.
import {DeviceEventEmitter, Dimensions, Platform, type EmitterSubscription} from 'react-native';
import {Navigation} from 'react-native-navigation';

import {Events, Preferences, Screens} from '@constants';
import {CONVERSATION_SLIDE_MS} from '@constants/navigation';
import NavigationStore from '@store/navigation_store';
import {isTablet} from '@utils/helpers';

import {openAsBottomSheet, openAttachmentOptions} from './navigation';

import type {FirstArgument} from '@typings/utils/utils';
import type {IntlShape} from 'react-intl';

jest.mock('@utils/helpers', () => ({
    ...jest.requireActual('@utils/helpers'),
    isTablet: jest.fn(),
}));

const mockDismissKeyboard = jest.fn();
jest.mock('@utils/keyboard', () => ({
    dismissKeyboard: (...args: unknown[]) => mockDismissKeyboard(...args),
}));

jest.mock('@components/compass_icon', () => {
    function CompassIcon() {
        return null;
    }
    CompassIcon.getImageSourceSync = jest.fn().mockReturnValue({});
    return {
        __esModule: true,
        default: CompassIcon,
    };
});

function expectShowModalCalledWith(screen: string, title: string, props?: Record<string, unknown>) {
    expect(Navigation.showModal).toHaveBeenCalledWith({
        stack: {
            children: [{
                component: {
                    id: screen,
                    name: screen,
                    passProps: {
                        ...props,
                        isModal: true,
                    },
                    options: expect.any(Object),
                },
            }],
        },
    });
}

function expectShowModalOverCurrentContext(screen: string, props?: Record<string, unknown>) {
    expectShowModalCalledWith(screen, '', props);
}

function expectOpenAsBottomSheetCalledWith(props: FirstArgument<typeof openAsBottomSheet>, isTabletDevice: boolean) {
    if (isTabletDevice) {
        expectShowModalCalledWith(props.screen, props.title, {closeButtonId: props.closeButtonId, ...props.props});
    } else {
        expectShowModalOverCurrentContext(props.screen, props.props);
    }
}

function expectDismissBottomSheetCalledWith(screenToDismiss: string, listenerCallback: jest.Mock) {
    expect(listenerCallback).toHaveBeenCalled();
    expect(NavigationStore.waitUntilScreensIsRemoved).toHaveBeenCalledWith(screenToDismiss);
}

function expectNotDismissBottomSheetCalledWith(listenerCallback: jest.Mock) {
    expect(listenerCallback).not.toHaveBeenCalled();
    expect(NavigationStore.waitUntilScreensIsRemoved).not.toHaveBeenCalled();
}

describe('openUserProfileModal', () => {
    const intl = {
        formatMessage: jest.fn(({defaultMessage}) => defaultMessage),
    } as unknown as IntlShape;
    const theme = Preferences.THEMES.denim;
    const props = {
        userId: 'user123',
    };

    let eventSubscription: EmitterSubscription;
    const listenerCallback = jest.fn();

    const openUserProfileModal = jest.requireActual('./navigation').openUserProfileModal;

    beforeAll(() => {
        eventSubscription = DeviceEventEmitter.addListener(Events.CLOSE_BOTTOM_SHEET, listenerCallback);
        jest.spyOn(NavigationStore, 'waitUntilScreensIsRemoved').mockImplementation();
    });
    beforeEach(() => {
        jest.clearAllMocks();
    });

    afterAll(() => {
        eventSubscription.remove();
    });

    it('should dismiss the keyboard', () => {
        openUserProfileModal(intl, theme, props);
        expect(mockDismissKeyboard).toHaveBeenCalled();
    });

    it('should dismiss the bottom sheet if screenToDismiss is provided', async () => {
        const screenToDismiss = Screens.BOTTOM_SHEET;
        await openUserProfileModal(intl, theme, props, screenToDismiss);
        expectDismissBottomSheetCalledWith(screenToDismiss, listenerCallback);
        expectOpenAsBottomSheetCalledWith({
            screen: Screens.USER_PROFILE,
            title: 'Profile',
            closeButtonId: 'close-user-profile',
            theme,
            props,
        }, false);
    });

    it('should not call dismiss if no screenToDismiss is provided', async () => {
        await openUserProfileModal(intl, theme, props);
        expectNotDismissBottomSheetCalledWith(listenerCallback);
        expectOpenAsBottomSheetCalledWith({
            screen: Screens.USER_PROFILE,
            title: 'Profile',
            closeButtonId: 'close-user-profile',
            theme,
            props,
        }, false);
    });
});

describe('openAttachmentOptions', () => {
    const intl = {
        formatMessage: jest.fn(({defaultMessage}) => defaultMessage),
    } as unknown as IntlShape;
    const theme = Preferences.THEMES.denim;
    const mockOnUploadFiles = jest.fn();
    const props = {
        onUploadFiles: mockOnUploadFiles,
        maxFilesReached: false,
        canUploadFiles: true,
        testID: 'test-attachment',
        fileCount: 0,
        maxFileCount: 5,
    };

    beforeEach(() => {
        jest.clearAllMocks();
        jest.mocked(isTablet).mockReturnValue(false);
    });

    it('should call openAsBottomSheet with correct parameters on non-tablet', () => {
        openAttachmentOptions(intl, theme, props);

        expectOpenAsBottomSheetCalledWith({
            screen: Screens.ATTACHMENT_OPTIONS,
            title: 'Files and media',
            closeButtonId: 'attachment-close-id',
            theme,
            props,
        }, false);
    });

    it('should call openAsBottomSheet with correct parameters on tablet', () => {
        jest.mocked(isTablet).mockReturnValue(true);

        openAttachmentOptions(intl, theme, props);

        expectOpenAsBottomSheetCalledWith({
            screen: Screens.ATTACHMENT_OPTIONS,
            title: 'Files and media',
            closeButtonId: 'attachment-close-id',
            theme,
            props,
        }, true);
    });

    it('should handle optional props correctly', () => {
        const minimalProps = {
            onUploadFiles: mockOnUploadFiles,
            maxFilesReached: true,
            canUploadFiles: false,
        };

        openAttachmentOptions(intl, theme, minimalProps);

        expectOpenAsBottomSheetCalledWith({
            screen: Screens.ATTACHMENT_OPTIONS,
            title: 'Files and media',
            closeButtonId: 'attachment-close-id',
            theme,
            props: minimalProps,
        }, false);
    });
});

describe('Android custom navigation bars', () => {
    const actual = jest.requireActual<typeof import('./navigation')>('./navigation');
    const width = Dimensions.get('window').width;
    const slide = (from: number, to: number) => ({
        translationX: {from, to, duration: CONVERSATION_SLIDE_MS, interpolation: {type: 'decelerate', factor: 1.5}},
    });

    it('slides conversations in from the right and back out without waiting for content', () => {
        const behind = -Math.round(width * 0.25);
        expect(actual.conversationSlideAnimations(width)).toEqual({
            push: {waitForRender: false, content: {enter: slide(width, 0), exit: slide(0, behind)}},
            pop: {content: {enter: slide(behind, 0), exit: slide(0, width)}},
        });
    });

    it.each([
        [Screens.CHANNEL, Screens.HOME],
        [Screens.GLOBAL_THREADS, Screens.HOME],
        [Screens.THREAD, Screens.GLOBAL_THREADS],
        [Screens.THREAD, Screens.CHANNEL],
        [Screens.THREAD, Screens.HOME],
    ])('pushes %s from %s with the React bar and the immediate slide', (name, origin) => {
        const previousOS = Platform.OS;
        Platform.OS = 'android';
        const visible = jest.spyOn(NavigationStore, 'getVisibleScreen').mockReturnValue(origin);
        const stack = jest.spyOn(NavigationStore, 'getScreensInStack').mockReturnValue([Screens.HOME, origin]);
        jest.mocked(Navigation.push).mockClear();
        try {
            actual.goToScreen(name, '', {});
            const options = jest.mocked(Navigation.push).mock.calls[0][1].component!.options!;
            expect(jest.mocked(Navigation.push).mock.calls[0][0]).toBe(origin);
            expect(options.topBar).toEqual(expect.objectContaining({visible: false, animate: false, height: 0}));
            expect(options.animations).toEqual(actual.conversationSlideAnimations(width));
            expect(JSON.stringify(options)).not.toContain('androidContentReadyId');
        } finally {
            Platform.OS = previousOS;
            visible.mockRestore();
            stack.mockRestore();
        }
    });
});

