import {
  protectedWallet
} from '../server/wallet-security.js';

import {
  createWallet
} from '../server/create-wallet.js';

export default protectedWallet(
  'create',
  async (req, res) => {
    const currency = req.query?.currency === 'USD' ? 'USD' : 'SLE';
    return createWallet(req, res, currency);
  }
);