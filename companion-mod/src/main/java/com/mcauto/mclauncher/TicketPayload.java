package com.mcauto.mclauncher;

import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.codec.ByteBufCodecs;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.Identifier;

/** One UTF-8 string (JSON) on the channel "mclauncher:ticket". The Paper plugin reads it. */
public record TicketPayload(String json) implements CustomPacketPayload {
	public static final Type<TicketPayload> TYPE =
		new Type<>(Identifier.fromNamespaceAndPath("mclauncher", "ticket"));

	public static final StreamCodec<FriendlyByteBuf, TicketPayload> CODEC =
		StreamCodec.composite(ByteBufCodecs.STRING_UTF8, TicketPayload::json, TicketPayload::new);

	@Override
	public Type<? extends CustomPacketPayload> type() {
		return TYPE;
	}
}
