<!--
	The terms of use. They say who is responsible for what is done with the app, and they protect whoever makes, hosts or
	shares it. They also state facts about the app (who holds tokens, that it takes no fee): when one of those changes, change it
	here. What changes the meaning gets a new VERSION (accepted.ts), so everybody is asked again. What happens with data is in the
	privacy policy (PrivacyText.svelte).
-->
<script lang="ts">
	import { GET_INJ } from '$lib/bridge/offers'
	import Contact from './Contact.svelte'
	import LegalText from './LegalText.svelte'
</script>

<LegalText>
	<p>
		In short: Injective Tools is a free interface that comes <strong>as is</strong>. You decide what to do with it and you sign every transaction yourself, so
		<strong>you alone are responsible for everything you do with it</strong>. Nobody who makes, runs, hosts or shares it is liable for a loss. If you don’t agree,
		don’t use it.
	</p>

	<section>
		<h2>1. This agreement</h2>
		<p>
			These terms are an agreement between you and Lahn, who makes and runs Injective Tools (“the app”). “We” and “us” means Lahn and everyone who contributes to
			the app, hosts it, shares it or helps to run it: these terms protect each of them. You accept them when you tick the box and press “Accept”, and by using the
			app. If you use it for a company or for someone else, you accept them for that company or person too, and confirm that you may.
		</p>
	</section>

	<section>
		<h2>2. What the app is</h2>
		<p>
			The app shows data from Injective and other networks, and helps you prepare transactions for exchanges, launchpads, staking, lending, bridges and other
			protocols that others run. You sign them with your own wallet, and blockchains and smart contracts that we don’t control carry them out. We are not an
			exchange, broker, bank, bridge, custodian or adviser, and we don’t act for you. We never have your keys, and we can’t stop, change or undo a transaction.
		</p>
		{#if GET_INJ}
			<p>
				We don’t hold your tokens. One service passes them on: when you use “Get INJ” on the Bridge page, your USDC goes to a relayer that Lahn runs, which buys INJ
				with it and sends you the INJ. These terms cover that too.
			</p>
		{:else}
			<p>We don’t hold your tokens, and they never pass through us. The app is free: we take no fee on anything you do with it.</p>
		{/if}
	</section>

	<section>
		<h2>3. Who may use it</h2>
		<p>
			You must be at least 18 years old and legally able to agree to these terms. Don’t use the app if you are on a sanctions list, if you live or are in a country
			or region under comprehensive sanctions, or if the app, or a service you reach through it, isn’t allowed where you are. Some protocols don’t serve every
			country: finding out and keeping to it is up to you. You are responsible for following every law that applies to you.
		</p>
	</section>

	<section>
		<h2>4. You are responsible</h2>
		<p>Everything you do with the app is your own decision and at your own risk. You alone are responsible for:</p>
		<ul>
			<li>every transaction and message you sign, and every approval, grant and one-click trading session you give;</li>
			<li>checking the network, token, contract, amount, price, fees and address before you sign, also when they come from a list you paste or upload;</li>
			<li>
				your wallet, keys, recovery phrase, devices and browser. A one-click trading session keeps a key in your browser: whoever gets hold of it can trade with your
				margin until the session ends or you turn it off;
			</li>
			<li>the tokens, payouts, votes and anything else you create, send or publish, and what they do to other people;</li>
			<li>your taxes, also what you have to withhold or report, and every permission or licence you need.</li>
		</ul>
		<p>What is done with your wallet or your device counts as done by you.</p>
	</section>

	<section>
		<h2>5. Risks</h2>
		<p>You can lose everything you put in. Among the risks:</p>
		<ul>
			<li><strong>Transactions are final.</strong> What goes to a wrong address or network, is burned or gets lost in a failed transfer can’t be brought back.</li>
			<li>
				<strong>Prices</strong> can move far and fast. With leverage you can lose your whole margin within moments, and a stop loss may fill at a worse price or not at
				all.
			</li>
			<li>
				<strong>Tokens</strong> can be created by anyone, with the name and picture of another one. Many, meme coins above all, end up worth nothing. That the app shows
				something doesn’t mean that it’s real, safe or checked by us.
			</li>
			<li>
				<strong>Staking and lending.</strong> Staked tokens are locked for weeks and can be slashed. Collateral can be liquidated. Liquid staking tokens, wrapped and
				bridged tokens and stablecoins can lose their value.
			</li>
			<li><strong>Smart contracts, bridges, wallets and networks</strong> have bugs, get hacked, stop working or change.</li>
			<li>
				<strong>What the app shows</strong> can be wrong, late or incomplete: balances, prices, profits, projections, warnings, and what it says in plain words about a
				transaction or a proposal.
			</li>
			<li>
				<strong>The app itself</strong>, its website, its server, its code or something it depends on could be attacked, and then show you false information or ask you to
				sign something harmful. Make sure that you’re on the right site, and check what your wallet shows every time before you sign.
			</li>
			<li><strong>Laws</strong> can change, and with them what your tokens are worth or what you may do with them.</li>
			<!-- The warning India's advertising council asks for, word for word. -->
			<li>
				<strong>No safety net.</strong> Crypto products and NFTs are unregulated and can be highly risky. There may be no regulatory recourse for any loss from such
				transactions.
			</li>
		</ul>
		<p>By using the app you confirm that you understand these risks and can bear the loss.</p>
	</section>

	<section>
		<h2>6. No advice</h2>
		<p>
			Nothing in the app is financial, investment, legal or tax advice, or an offer or a recommendation to buy, sell, hold, lend, stake or vote. Rates, projections,
			rankings and routes are estimates, not promises. We owe you no duties as an adviser, broker or trustee.
		</p>
	</section>

	<section>
		<h2>7. Services of others</h2>
		<p>
			The protocols, networks, bridges, wallets, price sources and websites you reach through the app belong to others, who have their own terms and fees. We don’t
			control, check or recommend them, and we are not responsible for what they do or don’t do. The app is independent: it isn’t made, run or approved by Injective
			Labs, the Injective Foundation, or any protocol or company that appears in it. Names and logos belong to their owners.
		</p>
	</section>

	<section>
		<h2>8. As is</h2>
		<p>
			The app and everything in it come “as is” and “as available”, without any warranty, express or implied, including of merchantability, fitness for a particular
			purpose, accuracy, security, availability, title and non-infringement. We don’t promise that it works, that it’s free of mistakes or attacks, or that it stays
			online. We may change it, limit it or shut it down at any time, without notice.
		</p>
	</section>

	<section>
		<h2>9. No liability</h2>
		<p>
			As far as the law allows, we are not liable for any loss or damage, whether direct, indirect, special, incidental, consequential or punitive, including lost
			tokens, money, profits, data or chances, that comes from:
		</p>
		<ul>
			<li>using the app, or not being able to use it;</li>
			<li>anything it shows, gets wrong or leaves out;</li>
			<li>any transaction, signature, approval, grant or session;</li>
			<li>the services of others;</li>
			<li>mistakes, delays, outages, hacks and other attacks, on the app too;</li>
			<li>anything that you or someone else does with it.</li>
		</ul>
		<p>
			This holds whatever a claim is based on, negligence included, and even if we knew that the loss was possible. As far as the law allows, you give up every such
			claim against us. We stay liable for fraud, and for whatever else the law doesn’t let us exclude; where it lets us set a limit, that is what you paid us for
			using the app.
		</p>
	</section>

	<section>
		<h2>10. Claims by others</h2>
		<p>
			If someone makes a claim against us because of what you did with the app, or because you broke these terms, a law or someone’s rights, you pay for our losses
			and costs, including reasonable legal fees.
		</p>
	</section>

	<section>
		<h2>11. What you may not do</h2>
		<p>
			Don’t use the app to break the law, launder money, get around sanctions, manipulate a market, or deceive or harm people, for example with a token that passes
			itself off as another one. Don’t attack or overload the app, don’t get around its limits, and don’t pretend to be us.
		</p>
	</section>

	<section>
		<h2>12. Your data</h2>
		<p>
			The app has no accounts and no trackers. The <a href="/privacy">privacy policy</a> says what we and others learn about you when you use it. What happens on a
			blockchain is public for good.
		</p>
	</section>

	<section>
		<h2>13. Law and disputes</h2>
		<p>
			The law of India applies to these terms and to everything that has to do with the app, whatever country you use it from. Disputes go to the courts in India, and
			only to them. Nothing here takes away a right that the law doesn’t let you give up.
		</p>
	</section>

	<section>
		<h2>14. Contact</h2>
		<p>Questions, complaints and requests about your data go to Lahn: <Contact />.</p>
	</section>

	<section>
		<h2>15. Changes</h2>
		<p>
			We may change these terms. The date at the top is that of the latest version, and a new version asks for your agreement before you go on. If a part of these
			terms turns out not to hold, the rest still does. If we don’t act on a breach, we don’t give up the right to.
		</p>
	</section>
</LegalText>
