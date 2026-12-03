import { observable, runInAction } from 'mobx';
import { setStoredItemsByKey } from '../../utils/session-storage';
import TransactionsStore from '../transactions-store';

describe('TransactionsStore', () => {
    beforeEach(() => {
        sessionStorage.clear();
    });

    it('loads cached transactions before the active account ID is available', () => {
        const loginid = 'CR123456';
        const cachedTransactions = [{ type: 'contract', data: 'saved transaction' }];
        setStoredItemsByKey('transaction_cache', { [loginid]: cachedTransactions });

        const client = observable({ loginid: '' });
        const store = new TransactionsStore(
            { run_panel: { run_id: '' } } as ConstructorParameters<typeof TransactionsStore>[0],
            { client } as ConstructorParameters<typeof TransactionsStore>[1]
        );

        expect(store.transactions).toEqual([]);
        runInAction(() => {
            client.loginid = loginid;
        });
        expect(store.transactions).toEqual(cachedTransactions);

        store.disposeReactionsFn();
    });
});
