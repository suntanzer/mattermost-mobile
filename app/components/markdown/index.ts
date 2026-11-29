// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';

import {observeConfigBooleanValue, observeConfigIntValue} from '@queries/servers/system';
import {sharedDatabaseObservable} from '@utils/shared_db_observable';

import Markdown from './markdown';

import type {WithDatabaseArgs} from '@typings/database/database';

const enhanced = withObservables([], ({database}: WithDatabaseArgs) => {
    const enableLatex = sharedDatabaseObservable(database, 'configBool:EnableLatex', () => observeConfigBooleanValue(database, 'EnableLatex'));
    const enableInlineLatex = sharedDatabaseObservable(database, 'configBool:EnableInlineLatex', () => observeConfigBooleanValue(database, 'EnableInlineLatex'));
    const maxNodes = sharedDatabaseObservable(database, 'configInt:MaxMarkdownNodes', () => observeConfigIntValue(database, 'MaxMarkdownNodes'));
    const minimumHashtagLength = sharedDatabaseObservable(database, 'configInt:MinimumHashtagLength', () => observeConfigIntValue(database, 'MinimumHashtagLength'));

    return {
        enableLatex,
        enableInlineLatex,
        maxNodes,
        minimumHashtagLength,
    };
});

export default withDatabase(enhanced(React.memo(Markdown)));
