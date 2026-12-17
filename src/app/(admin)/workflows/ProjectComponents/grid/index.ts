'use client';

import dynamic from 'next/dynamic';
import { createElement } from 'react';
import TableSkeleton from './UniverSheet/components/TableSkeleton';

export const UniverSheet = dynamic(
    () => import('./UniverSheet/index').then(module => module.default),
    {
        ssr: false,
        loading: () => createElement(
            'div',
            { className: 'relative w-full h-full min-h-[260px] bg-white' },
            createElement(TableSkeleton)
        ),
    },
);
