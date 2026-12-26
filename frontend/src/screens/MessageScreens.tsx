import { useNavigation } from '@react-navigation/native';

import { Button, Empty, Page, Panel } from '@/components/ui';

function Message({ title, heading, hint }: { title: string; heading: string; hint: string }) {
  const nav = useNavigation<any>();
  return (
    <Page title={title} narrow>
      <Panel><Empty title={heading} hint={hint} action={<Button title="Go to today" onPress={() => nav.navigate('Home', undefined, { pop: true })} />} /></Panel>
    </Page>
  );
}
export const AccessDeniedScreen = () => (
  <Message title="No access" heading="Your role cannot open this page" hint="If you need it for your work, ask the clinic owner to change your role in Settings." />
);
export const NotFoundScreen = () => (
  <Message title="Page not found" heading="There is nothing at this address" hint="The link may be old or mistyped." />
);
