// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React, {type ComponentProps} from 'react';

import Message from './message';
import {observePostTextData, type PostTextData} from './observables';

import type {WithDatabaseArgs} from '@typings/database/database';

type Props = ComponentProps<typeof Message> & {textData?: PostTextData};

const ResolvedMessage = ({textData, ...props}: Props & {textData: PostTextData}) => (
    React.createElement(Message, {...props, ...textData})
);

const enhanced = withObservables([], ({database}: WithDatabaseArgs) => ({
    textData: observePostTextData(database),
}));
const ObservedMessage = withDatabase(enhanced(ResolvedMessage));

const MessageWithData = (props: Props) => (props.textData ? (
    React.createElement(ResolvedMessage, {...props, textData: props.textData})
) : (
    React.createElement(ObservedMessage, props)
));

export default MessageWithData;
