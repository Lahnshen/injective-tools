<!--
	The privacy policy: what happens with data about whoever uses the app. Every sentence is a fact about the code: what the
	servers keep and log, what the browser keeps, whom the app asks. When one of those changes, change it here, and the date in
	routes/privacy. It covers the bridge's server too (github.com/Lahnshen/bridge), which the same person runs, and the tunnel in
	front of both (cloudflared): that one logs the address of a request that breaks off, and a wallet's can be in it.
-->
<script lang="ts">
	import { GET_INJ } from '$lib/bridge/offers'
	import Contact from './Contact.svelte'
	import LegalText from './LegalText.svelte'
</script>

<LegalText>
	<p>
		In short: Injective Tools has <strong>no accounts, no cookies, no trackers and no ads</strong>. We don’t ask who you are, we keep no log of your visits, and we
		sell nothing about you. But blockchains are public, and the services that the app gets its data from see what they are asked.
	</p>

	<section>
		<h2>1. Who runs the app</h2>
		<p>
			Lahn runs Injective Tools (“the app”) and decides what happens with data about you in it. “We” means Lahn. Questions and requests go to <Contact />.
		</p>
	</section>

	<section>
		<h2>2. What our servers handle</h2>
		<p>The app has a server of its own, and the Bridge and Consolidate pages use a second one (bridge.lahn.dev). They handle:</p>
		<ul>
			<li><strong>Your IP address</strong>, so that nobody can flood them with requests. It stays in memory for a few minutes.</li>
			<li>
				<strong>The addresses you connect or look up</strong>, to read their balances, positions, NFTs, permissions and transfers. The answers stay in memory for 90
				minutes at most, so that pages open faster.
			</li>
			<li>
				<strong>Your sign-in for the Community BuyBack</strong>: your address, the amount and a message you sign. We pass them on to Injective, which issues the ticket
				you need, and keep nothing.
			</li>
			{#if GET_INJ}
				<li><strong>“Get INJ” swaps</strong>: your address, the amount and the time. We keep them, so that a swap can be finished or paid back.</li>
			{/if}
			<li>
				<strong>Errors</strong>, in a log. Your IP address isn’t in it, but the wallet address that a failed request was about can be. New entries replace the oldest
				ones.
			</li>
		</ul>
		<p>
			We use this for nothing else, and we don’t try to find out who is behind an address. Our servers also store public blockchain data, such as who owns an NFT,
			trades of meme coins, and USDC transfers between networks. Anyone can read that on the blockchain.
		</p>
	</section>

	<section>
		<h2>3. What your browser keeps</h2>
		<p>
			Your settings, your wallets’ addresses, recent transfers, unfinished payouts and consolidations, the keys of one-click trading sessions, and that you accepted
			the terms. This stays on your device until you delete the site’s data in your browser.
		</p>
	</section>

	<section>
		<h2>4. Who else sees something</h2>
		<p>Your browser asks others directly. Like any website, they see your IP address, and they see the address or the transaction it’s about:</p>
		<ul>
			<li><strong>Injective’s public servers</strong>, for balances, prices, orders and transactions;</li>
			<li><strong>TrueCurrent and its market makers</strong>, on the Perps page: your address, and the market and size you want a price for;</li>
			<li><strong>public servers of other networks</strong>, on the Bridge and Consolidate pages;</li>
			<li><strong>Blockscout</strong>, in the explorer;</li>
			<li><strong>servers with pictures</strong> of tokens, meme coins and NFTs, some of them chosen by whoever made the coin or the NFT;</li>
			<li>
				<strong>Injective’s location service</strong>, when you join the Community BuyBack: it tells the app your country, since Injective doesn’t offer the BuyBack
				everywhere.
			</li>
		</ul>
		<p>
			Our servers ask others too, such as Choice, sprout.fun, Blockscout, Circle, LI.FI, Relay, deBridge, Across and Skip. These get the addresses and amounts that a
			request is about, but not your IP address.
		</p>
		<p>
			Cloudflare carries the traffic to our servers. It sees your IP address and what you open, and shows us totals, such as the number of visits per country. The
			servers stand at a hosting company.
		</p>
		<p>Each of them, and your wallet, has a privacy policy of its own. Some are in other countries than you. Everything is encrypted on the way.</p>
	</section>

	<section>
		<h2>5. Blockchains are public</h2>
		<p>What you send to a blockchain (addresses, amounts, messages, votes) can be read by anyone, and nobody can change or delete it, us included.</p>
	</section>

	<section>
		<h2>6. Why we may do this</h2>
		<p>
			Without this data the app can’t do what you ask of it, and we have a legitimate interest in keeping it running and safe. We give the data to nobody else, unless
			the law makes us.
		</p>
	</section>

	<section>
		<h2>7. Your rights</h2>
		<p>
			Depending on where you live, you can ask what we have about you, have it corrected or deleted, object to what we do with it, and complain to a data protection
			authority. Write to us at the address above. We keep so little that we often can’t tell what belongs to you. Your message to us is kept until the matter is
			closed.
		</p>
	</section>

	<section>
		<h2>8. Under 18</h2>
		<p>The app isn’t for anyone under 18, and we don’t knowingly handle data about them.</p>
	</section>

	<section>
		<h2>9. Changes</h2>
		<p>When the app handles data differently, we change this page. The date at the top is that of the latest version.</p>
	</section>
</LegalText>
