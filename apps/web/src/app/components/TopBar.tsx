import type { ReactNode } from 'react';
import { PageHeader } from './shell/kit';

interface TopBarProps {
  title: string;
  subtitle: string;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}

export function TopBar({ title, subtitle, eyebrow, actions }: TopBarProps) {
  return <PageHeader eyebrow={eyebrow} title={title} subtitle={subtitle} actions={actions} />;
}
