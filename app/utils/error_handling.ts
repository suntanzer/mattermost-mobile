// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import Emm from '@mattermost/react-native-emm';
import {defineMessages} from 'react-intl';
import {Alert} from 'react-native';
import {setJSExceptionHandler} from 'react-native-exception-handler';

import {isDatabaseCorruptionError} from '@database/manager/corruption';
import {DEFAULT_LOCALE, getTranslations} from '@i18n';
import {dismissAllModals, dismissAllOverlays} from '@screens/navigation';
import {isBetaApp} from '@utils/general';
import {
    captureException,
    captureJSException,
    initializeSentry,
} from '@utils/sentry';

import {logWarning} from './log';

const messages = defineMessages({
    title: {
        id: 'mobile.error_handler.title',
        defaultMessage: 'Unexpected error occurred',
    },
    description: {
        id: 'mobile.error_handler.description',
        defaultMessage: '\nTap relaunch to open the app again. After restart, you can report the problem from the settings menu.\n',
    },
    button: {
        id: 'mobile.error_handler.button',
        defaultMessage: 'Relaunch',
    },
    corruptDescription: {
        id: 'mobile.error_handler.database_corrupt.description',
        defaultMessage: '\nThe local message cache is damaged. The app will close; open it again and it rebuilds the cache from the server (needs a network connection). You stay signed in.\n',
    },
    corruptButton: {
        id: 'mobile.error_handler.database_corrupt.button',
        defaultMessage: 'Close app',
    },
});

class JavascriptAndNativeErrorHandlerSingleton {
    initializeErrorHandling = () => {
        initializeSentry();
        setJSExceptionHandler(this.errorHandler, false);

        // setNativeExceptionHandler(this.nativeErrorHandler, false);
    };

    nativeErrorHandler = (e: string) => {
        logWarning('Handling native error ' + e);
        captureException(e);
    };

    errorHandler = (e: unknown, isFatal: boolean) => {
        if (__DEV__ && !e && !isFatal) {
            // react-native-exception-handler redirects console.error to call this, and React calls
            // console.error without an exception when prop type validation fails, so this ends up
            // being called with no arguments when the error handler is enabled in dev mode.
            return;
        }

        logWarning('Handling Javascript error', e, isFatal);

        if (isBetaApp || isFatal) {
            captureJSException(e, isFatal);
        }

        const corrupt = isDatabaseCorruptionError(e);
        if (corrupt) {
            // Required lazily: the database manager pulls in most of the app.
            require('@database/manager').default.markServerDatabasesCorrupt().catch((error: unknown) => {
                logWarning('Unable to mark corrupt database', error);
            });
        }

        if (isFatal && e instanceof Error) {
            const translations = getTranslations(DEFAULT_LOCALE);
            const description = corrupt ? messages.corruptDescription : messages.description;
            const button = corrupt ? messages.corruptButton : messages.button;

            Alert.alert(
                translations[messages.title.id],
                (translations[description.id] ?? description.defaultMessage) + `\n\n${e.message}\n\n${e.stack}`,
                [{
                    text: translations[button.id] ?? button.defaultMessage,
                    onPress: async () => {
                        if (corrupt) {
                            Emm.exitApp();
                            return;
                        }
                        await dismissAllModals();
                        await dismissAllOverlays();
                    },
                }],
                {cancelable: false},
            );
        }
    };
}

const JavascriptAndNativeErrorHandler = new JavascriptAndNativeErrorHandlerSingleton();
export default JavascriptAndNativeErrorHandler;
