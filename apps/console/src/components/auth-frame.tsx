import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import type { ReactNode } from 'react';

export function AuthFrame({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <Center role="main" axis="both" padding={6} minHeight="100%">
      <VStack gap={4} width={520} maxWidth="100%">
        <VStack gap={1}>
          <Text type="label" color="secondary">
            GRAVESHIFT CONSOLE
          </Text>
          <Heading level={1} id="auth-title">
            {title}
          </Heading>
          <Text type="supporting" color="secondary">
            {description}
          </Text>
        </VStack>
        <Card padding={5}>
          <VStack gap={4}>
            {children}
            {footer}
          </VStack>
        </Card>
      </VStack>
    </Center>
  );
}
